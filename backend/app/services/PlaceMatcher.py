"""Pin AI-drafted activities to curated attractions, whose positions are checked.

A drafted place that is one of ours takes our name, position and introduction.
Any other place keeps the coordinates and introduction the AI gave.
"""

import math
from dataclasses import dataclass

from sqlalchemy.orm import Session

from backend.app.models.attraction import Attraction
from backend.app.models.trip import Trip
from backend.app.repositories.AttractionRepository import (
    MIN_CONTAINED_KEY,
    AttractionRepository,
    place_key,
)
from backend.app.schemas.activity import LocatedProposal
from backend.app.schemas.AiChat import AiChatDraftActivity, AiChatDraftContent

MAX_SAVED_PLACES = 40
SAVED_PLACE_SUMMARY = 160
# Padding around the destination's area, in degrees (roughly 20 km).
AREA_PADDING = 0.2
# How far the AI's own coordinates may be from a curated place of the same name.
# AI positions can be a few kilometres out, but never in another city.
SAME_NAME_RADIUS_KM = 50.0
# A partial name match ("Central Park Zoo, Manhattan") must also be close by.
PARTIAL_NAME_RADIUS_KM = 2.0

# How a curated name relates to the drafted place, best first.
_SAME, _NAMED_INSIDE, _NAME_INSIDE = 0, 1, 2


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


def _padded_area(trip: Trip | None) -> dict[str, float] | None:
    area = trip.destination_location if trip is not None else None
    if area is None:
        return None
    return {
        "south": max(-90.0, area["south"] - AREA_PADDING),
        "north": min(90.0, area["north"] + AREA_PADDING),
        "west": max(-180.0, area["west"] - AREA_PADDING),
        "east": min(180.0, area["east"] + AREA_PADDING),
        "latitude": area["latitude"],
        "longitude": area["longitude"],
    }


def _inside(area: dict[str, float], row: Attraction) -> bool:
    if not area["south"] <= row.latitude <= area["north"]:
        return False
    if area["west"] <= area["east"]:
        return area["west"] <= row.longitude <= area["east"]
    return row.longitude >= area["west"] or row.longitude <= area["east"]


def _activity_keys(activity: AiChatDraftActivity) -> tuple[set[str], set[str]]:
    """Keys naming the whole place, and keys a curated name may appear inside.

    The title only counts as a whole name: "Walk from Central Park to Times
    Square" must not be pinned to Central Park.
    """
    location = place_key(activity.location)
    head = place_key(activity.location.split(",")[0])
    whole = {location, head, place_key(activity.title)} - {""}
    partial = {location, head} - {""}
    return whole, partial


def _relation(row: Attraction, whole: set[str], partial: set[str]) -> int | None:
    name = place_key(row.name)
    if name in whole:
        return _SAME
    if len(name) >= MIN_CONTAINED_KEY and any(name in key for key in partial):
        return _NAMED_INSIDE
    if any(len(key) >= MIN_CONTAINED_KEY and key in name for key in partial):
        return _NAME_INSIDE
    return None


class PlaceMatcher:
    def __init__(self, session: Session):
        self.repository = AttractionRepository(session)

    def saved_places(self, trip: Trip) -> list[dict[str, object]]:
        """Curated attractions around the destination, offered to the AI as reliable places."""
        area = _padded_area(trip)
        if area is not None:
            rows = self.repository.search(
                bounds=(area["south"], area["north"], area["west"], area["east"])
            )
            # The places nearest the destination's centre, not the first names A to Z.
            centre = (area["latitude"], area["longitude"])
            rows.sort(key=lambda row: _distance_km(centre, (row.latitude, row.longitude)))
            rows = rows[:MAX_SAVED_PLACES]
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

    def _best(
        self,
        activity: AiChatDraftActivity,
        found: list[Attraction],
        area: dict[str, float] | None,
    ) -> Attraction | None:
        whole, partial = _activity_keys(activity)
        point = (
            (activity.latitude, activity.longitude)
            if activity.latitude is not None and activity.longitude is not None
            else None
        )
        best: tuple[tuple[float, ...], Attraction] | None = None
        for row in found:
            relation = _relation(row, whole, partial)
            if relation is None:
                continue
            position = (row.latitude, row.longitude)
            if point is not None:
                # The AI said where the place is: ours must be the same one.
                distance = _distance_km(point, position)
                radius = SAME_NAME_RADIUS_KM if relation == _SAME else PARTIAL_NAME_RADIUS_KM
                if distance > radius:
                    continue
            elif relation == _NAME_INSIDE:
                # "Central Park" could be "Central Park Zoo"; without a position, leave it.
                continue
            elif area is not None:
                inside = _inside(area, row)
                if relation == _NAMED_INSIDE and not inside:
                    continue
                # Same name in several cities: prefer the one near the destination.
                distance = _distance_km((area["latitude"], area["longitude"]), position)
            else:
                distance = 0.0
            # The more specific of two partial matches wins: "Central Park Zoo" over "Central Park".
            score = (relation, -len(place_key(row.name)), distance)
            if best is None or score < best[0]:
                best = (score, row)
        return best[1] if best is not None else None

    def match(self, draft: AiChatDraftContent, trip: Trip | None = None) -> list[MatchedActivity]:
        """Use a curated attraction's name, position and introduction when the place is one.
        Otherwise keep the AI's own coordinates and introduction."""
        keys = [key for item in draft.proposals for group in _activity_keys(item) for key in group]
        found = self.repository.place_candidates(keys)
        area = _padded_area(trip)
        matched = []
        for activity in draft.proposals:
            attraction = self._best(activity, found, area)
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

    def pin(self, draft: AiChatDraftContent, trip: Trip | None = None) -> AiChatDraftContent:
        """The draft with curated places filled in, as saved and shown to members."""
        items = [item.activity for item in self.match(draft, trip)]
        return draft.model_copy(update={"proposals": items})

    def located(self, draft: AiChatDraftContent, trip: Trip | None = None) -> list[LocatedProposal]:
        """Proposals to create when a draft is accepted, linked to curated attractions."""
        return [
            LocatedProposal.model_validate(
                item.activity.model_dump() | {"attraction_id": item.attraction_id}
            )
            for item in self.match(draft, trip)
        ]
