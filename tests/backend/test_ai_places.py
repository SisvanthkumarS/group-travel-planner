"""AI drafts carry map positions and place introductions, pinned to curated attractions."""

import os
from datetime import date
from uuid import uuid4

import pytest
from sqlalchemy import create_engine, delete, select
from sqlalchemy.orm import Session

from backend.app.models import (
    AiChatDraft,
    AiChatMessage,
    AiChatSession,
    Attraction,
    Proposal,
    Trip,
    TripMember,
    User,
)
from backend.app.repositories.AiChatRepository import AiChatRepository
from backend.app.schemas.AiChat import (
    AiChatDraftActivity,
    AiChatDraftContent,
    AiChatDraftDecisionRequest,
)
from backend.app.services.AiChatService import AiChatService
from backend.app.services.PlaceMatcher import PlaceMatcher

BASE = {
    "title": "Park",
    "description": "Walk around",
    "location": "Somewhere",
    "estimated_cost": "0",
    "starts_at": "2090-01-01T13:00:00Z",
    "ends_at": "2090-01-01T14:00:00Z",
}


@pytest.mark.parametrize(
    ("given", "expected"),
    [
        ({"latitude": 40.78, "longitude": -73.96}, (40.78, -73.96)),
        ({"latitude": "40.78", "longitude": "-73.96"}, (40.78, -73.96)),
        ({"latitude": 91, "longitude": 0}, (None, None)),
        ({"latitude": 40.78}, (None, None)),
        ({"latitude": 0, "longitude": 0}, (None, None)),
        ({"latitude": "north", "longitude": 1}, (None, None)),
        ({"latitude": True, "longitude": 1}, (None, None)),
        ({"latitude": float("nan"), "longitude": 1}, (None, None)),
        # Other ways models write a position.
        ({"lat": 40.78, "lng": -73.96}, (40.78, -73.96)),
        ({"lat": 40.78, "lon": -73.96}, (40.78, -73.96)),
        ({"coordinates": {"lat": 40.78, "lng": -73.96}}, (40.78, -73.96)),
        ({"coordinates": {"latitude": 40.78, "longitude": -73.96}}, (40.78, -73.96)),
        ({"coordinates": [40.78, -73.96]}, (40.78, -73.96)),
        ({"coordinates": "40.78, -73.96"}, (40.78, -73.96)),
        ({"coordinates": [40.78]}, (None, None)),
        ({"latitude": None, "longitude": None, "lat": 1.5, "lng": 2.5}, (1.5, 2.5)),
    ],
)
def test_bad_coordinates_are_dropped_not_rejected(given, expected):
    activity = AiChatDraftActivity.model_validate(BASE | given)
    assert (activity.latitude, activity.longitude) == expected


def test_place_summary_is_tidied():
    assert AiChatDraftActivity.model_validate(BASE).place_summary is None
    blank = AiChatDraftActivity.model_validate(BASE | {"place_summary": "  \n "})
    assert blank.place_summary is None
    spaced = AiChatDraftActivity.model_validate(BASE | {"place_summary": " A\n park. "})
    assert spaced.place_summary == "A park."
    long = AiChatDraftActivity.model_validate(BASE | {"place_summary": "x" * 900})
    assert len(long.place_summary) == 600 and long.place_summary.endswith("…")


@pytest.fixture
def data():
    url = os.environ.get("TEST_DATABASE_URL")
    if not url:
        pytest.skip("TEST_DATABASE_URL is required for PostgreSQL integration tests")
    engine = create_engine(url)
    session = Session(engine)
    city = f"Test City {uuid4().hex[:8]}"
    name = f"Harbor Tower {uuid4().hex[:6]}"
    user = User(
        user_name=uuid4().hex[:20], email=f"{uuid4()}@example.com", password_hash="x"
    )
    session.add(user)
    session.flush()
    trip = Trip(
        name="AI places",
        destination=city,
        timezone="America/New_York",
        start_date=date(2090, 1, 1),
        end_date=date(2090, 1, 2),
        organizer_id=user.user_id,
        destination_latitude=40.7,
        destination_longitude=-74.0,
        destination_south=40.6,
        destination_west=-74.1,
        destination_north=40.8,
        destination_east=-73.9,
    )
    session.add(trip)
    session.flush()
    session.add(
        TripMember(trip_id=trip.trip_id, user_id=user.user_id, role="ORGANIZER")
    )
    attraction = Attraction(
        name=name,
        city=city,
        latitude=40.701,
        longitude=-74.012,
        summary="Observation deck above the harbor.",
    )
    far = Attraction(
        name="Far Away Place", city=city, latitude=10.0, longitude=10.0, summary="x"
    )
    session.add_all([attraction, far])
    session.commit()
    ids = {
        "user": user.user_id,
        "trip": trip.trip_id,
        "attraction": attraction.attraction_id,
        "name": name,
        "city": city,
    }
    try:
        yield session, ids
    finally:
        session.rollback()
        session.execute(delete(Proposal).where(Proposal.trip_id == ids["trip"]))
        session.execute(delete(Trip).where(Trip.trip_id == ids["trip"]))
        session.execute(delete(Attraction).where(Attraction.city == city))
        session.execute(delete(User).where(User.user_id == ids["user"]))
        session.commit()
        session.close()
        engine.dispose()


def test_saved_places_come_from_the_destination_area(data):
    session, ids = data
    trip = session.get(Trip, ids["trip"])
    places = PlaceMatcher(session).saved_places(trip)
    names = [place["name"] for place in places]
    assert ids["name"] in names and "Far Away Place" not in names
    mine = next(place for place in places if place["name"] == ids["name"])
    assert mine == {
        "name": ids["name"],
        "city": ids["city"],
        "latitude": 40.701,
        "longitude": -74.012,
        "summary": "Observation deck above the harbor.",
    }


def test_accepted_draft_keeps_map_details_and_uses_curated_positions(data):
    session, ids = data
    repo = AiChatRepository(session)
    chat = repo.add_chat(
        AiChatSession(trip_id=ids["trip"], user_id=ids["user"], title="Plan")
    )
    message = repo.add_message(
        AiChatMessage(chat_id=chat.chat_id, role="ASSISTANT", content="Two ideas")
    )
    draft = AiChatDraftContent.model_validate(
        {
            "kind": "ITINERARY",
            "proposals": [
                # A curated place, named loosely, with slightly wrong AI coordinates.
                BASE
                | {
                    "title": "Sunset views",
                    "location": ids["name"].upper().replace(" ", "-"),
                    "latitude": 40.9,
                    "longitude": -74.3,
                    "place_summary": "AI's own words.",
                },
                # Not curated: the AI's details are kept.
                BASE
                | {
                    "title": "Pier walk",
                    "location": "Pier 17",
                    "latitude": 40.7056,
                    "longitude": -74.0019,
                    "place_summary": "A pier with shops and views.",
                    "starts_at": "2090-01-01T14:00:00Z",
                    "ends_at": "2090-01-01T15:00:00Z",
                },
            ],
        }
    )
    pinned = PlaceMatcher(session).pin(draft)
    first = pinned.proposals[0]
    assert (first.location, first.latitude, first.longitude) == (
        ids["name"],
        40.701,
        -74.012,
    )
    assert first.place_summary == "Observation deck above the harbor."
    saved = repo.add_draft(
        AiChatDraft(message_id=message.message_id, **pinned.model_dump(mode="json"))
    )
    session.commit()

    result = AiChatService(session).decide_draft(
        chat.chat_id,
        saved.draft_id,
        AiChatDraftDecisionRequest(decision="ACCEPT"),
        ids["user"],
    )
    assert result.status == "ACCEPTED"
    assert result.proposals[1].place_summary == "A pier with shops and views."
    rows = session.scalars(
        select(Proposal)
        .where(Proposal.trip_id == ids["trip"])
        .order_by(Proposal.starts_at)
    ).all()
    assert [
        (p.location, p.attraction_id, p.latitude, p.longitude, p.place_summary)
        for p in rows
    ] == [
        (
            ids["name"],
            ids["attraction"],
            40.701,
            -74.012,
            "Observation deck above the harbor.",
        ),
        ("Pier 17", None, 40.7056, -74.0019, "A pier with shops and views."),
    ]


def _activity(location, title="Visit", lat=None, lng=None):
    return AiChatDraftActivity.model_validate(
        BASE
        | {
            "title": title,
            "location": location,
            "latitude": lat,
            "longitude": lng,
            "place_summary": "AI words.",
        }
    )


def _pins(session, trip, *activities):
    kind = "PROPOSAL" if len(activities) == 1 else "ITINERARY"
    draft = AiChatDraftContent(kind=kind, proposals=list(activities))
    return PlaceMatcher(session).match(draft, trip)


def test_curated_position_wins_and_ai_position_fills_the_gaps(data):
    session, ids = data
    trip = session.get(Trip, ids["trip"])
    tag = ids["name"].split()[-1]
    museum = Attraction(
        name=f"The Solomon {tag} Museum",
        city=ids["city"],
        latitude=40.75,
        longitude=-74.05,
        summary="Curated museum.",
    )
    session.add(museum)
    session.flush()
    name = ids["name"]
    found = _pins(
        session,
        trip,
        # Leading "The" and punctuation do not matter; no AI position needed.
        _activity(f"Solomon {tag} Museum!"),
        # The curated name inside a longer location, near the AI's position.
        _activity(f"{name} observation deck, Manhattan", lat=40.702, lng=-74.011),
        # The same partial match, but the AI puts it far away: not ours.
        _activity(f"{name} observation deck", lat=40.9, lng=-74.3),
        # A shortened name inside the curated one, confirmed by position.
        _activity(f"{tag} Museum", lat=40.751, lng=-74.049),
        # ...but without a position it could be anything, so it is left alone.
        _activity(f"{tag} Museum"),
        # A title that only mentions the place does not pin the activity.
        _activity("Riverside walk", title=f"Walk from {name} to the river"),
        # Same name, other side of the world.
        _activity(name, lat=-33.86, lng=151.21),
        # Not curated: the AI's own position stays.
        _activity("Pier 17", lat=40.7056, lng=-74.0019),
    )
    assert [item.attraction_id for item in found] == [
        museum.attraction_id,
        ids["attraction"],
        None,
        museum.attraction_id,
        None,
        None,
        None,
        None,
    ]
    first = found[0].activity
    assert (first.location, first.latitude, first.longitude, first.place_summary) == (
        museum.name,
        40.75,
        -74.05,
        "Curated museum.",
    )
    kept = found[-1].activity
    assert (kept.location, kept.latitude, kept.longitude, kept.place_summary) == (
        "Pier 17",
        40.7056,
        -74.0019,
        "AI words.",
    )
    assert (found[6].activity.latitude, found[6].activity.longitude) == (-33.86, 151.21)


def test_without_a_position_the_destination_decides_between_same_names(data):
    session, ids = data
    trip = session.get(Trip, ids["trip"])
    twin = Attraction(
        name=ids["name"],
        city=f"{ids['city']} Abroad",
        latitude=48.85,
        longitude=2.35,
        summary="Same name, another city.",
    )
    session.add(twin)
    session.flush()
    try:
        [found] = _pins(session, trip, _activity(ids["name"]))
        assert found.attraction_id == ids["attraction"]
    finally:
        session.delete(twin)
        session.flush()
