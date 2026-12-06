"""Seed a local demo user and upcoming trip after migrations."""

import os
import sys
from datetime import UTC, date, datetime, time, timedelta
from decimal import Decimal
from pathlib import Path
from zoneinfo import ZoneInfo

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from backend.app.core.database import SessionLocal
from backend.app.core.security import hash_password
from backend.app.models import AiChatMessage, AiChatSession, TripMember, User
from backend.app.models.activity import (
    EligibleVoter,
    ItineraryItem,
    Poll,
    Proposal,
    Vote,
    VoteHistory,
)
from backend.app.models.trip import Trip
from sqlalchemy import select

DEMO_USERNAME = "demo.traveler"
DEMO_EMAIL = "demo.traveler@example.com"
DEMO_PASSWORD = "TravelDemo2026!"
DEMO_USERS = (
    (DEMO_USERNAME, DEMO_EMAIL),
    ("maya.chen", "maya.chen@example.com"),
    ("leo.martin", "leo.martin@example.com"),
    ("nina.patel", "nina.patel@example.com"),
)

DEMO_TRIPS = (
    {
        "name": "New York City Getaway",
        "destination": "New York, NY",
        "start_offset": 30,
        "duration": 2,
        "timezone": "America/New_York",
        "organizer": DEMO_USERNAME,
        "members": (DEMO_USERNAME, "maya.chen", "leo.martin", "nina.patel"),
        "activities": (
            {
                "title": "Morning in Central Park",
                "description": "A relaxed walk through the park with time for coffee and photos.",
                "cost": "12.00",
                "location": "Central Park",
                "lat": 40.7829,
                "lon": -73.9654,
                "day": 0,
                "start": time(9, 30),
                "end": time(11, 0),
                "status": "APPROVED",
                "votes": ((DEMO_USERNAME, "YES"), ("maya.chen", "YES"), ("leo.martin", "YES")),
            },
            {
                "title": "The Metropolitan Museum of Art",
                "description": "Explore the galleries and meet on the museum steps afterward.",
                "cost": "30.00",
                "location": "The Metropolitan Museum of Art",
                "lat": 40.7794,
                "lon": -73.9632,
                "day": 1,
                "start": time(10, 0),
                "end": time(13, 0),
                "status": "APPROVED",
                "votes": ((DEMO_USERNAME, "YES"), ("maya.chen", "YES"), ("nina.patel", "YES")),
            },
            {
                "title": "Brooklyn Bridge and DUMBO",
                "description": "Walk across the bridge, then explore the waterfront in DUMBO.",
                "cost": "0.00",
                "location": "Brooklyn Bridge",
                "lat": 40.7061,
                "lon": -73.9969,
                "day": 2,
                "start": time(15, 0),
                "end": time(17, 0),
                "status": "APPROVED",
                "votes": ((DEMO_USERNAME, "YES"), ("leo.martin", "YES")),
            },
            {
                "title": "Sunset from Top of the Rock",
                "description": "Catch the city skyline at sunset; the group is still deciding.",
                "cost": "45.00",
                "location": "Top of the Rock",
                "lat": 40.7593,
                "lon": -73.9794,
                "day": 1,
                "start": time(18, 30),
                "end": time(20, 0),
                "status": "OPEN",
                "votes": ((DEMO_USERNAME, "YES"), ("maya.chen", "YES"), ("leo.martin", "NO")),
            },
            {
                "title": "Dinner in Chinatown",
                "description": "Pick a restaurant together before the first evening out.",
                "cost": "35.00",
                "location": "Chinatown",
                "lat": 40.7158,
                "lon": -73.9970,
                "day": 0,
                "start": time(19, 0),
                "end": time(20, 30),
                "status": "PENDING",
                "votes": (),
            },
            {
                "title": "Helicopter Tour",
                "description": "A scenic flight over Manhattan that the group voted down.",
                "cost": "250.00",
                "location": "Downtown Manhattan Heliport",
                "lat": 40.7012,
                "lon": -74.0090,
                "day": 2,
                "start": time(11, 0),
                "end": time(12, 0),
                "status": "REJECTED",
                "votes": ((DEMO_USERNAME, "NO"), ("maya.chen", "NO"), ("nina.patel", "NO")),
            },
        ),
        "messages": (
            (
                "maya.chen",
                "USER",
                "I found a few ideas for the first day. Central Park "
                "in the morning sounds relaxed.",
            ),
            (
                None,
                "ASSISTANT",
                "That leaves plenty of time to meet up for dinner. The Chinatown "
                "proposal is waiting for the group.",
            ),
            (
                "leo.martin",
                "USER",
                "I voted yes on the sunset view. The ticket price seems worth it.",
            ),
            (
                "demo.traveler",
                "USER",
                "Nice. Let's check everyone's votes before we lock that one in.",
            ),
        ),
    },
    {
        "name": "Montreal Food and Arts Weekend",
        "destination": "Montreal, QC",
        "start_offset": 60,
        "duration": 2,
        "timezone": "America/Toronto",
        "organizer": "maya.chen",
        "members": ("maya.chen", DEMO_USERNAME, "leo.martin", "nina.patel"),
        "activities": (
            {
                "title": "Old Montreal Walking Tour",
                "description": "A guided stroll through Old Montreal and the Old Port.",
                "cost": "24.00",
                "location": "Place d'Armes",
                "lat": 45.5048,
                "lon": -73.5560,
                "day": 0,
                "start": time(10, 0),
                "end": time(12, 0),
                "status": "APPROVED",
                "votes": (("maya.chen", "YES"), (DEMO_USERNAME, "YES"), ("leo.martin", "YES")),
            },
            {
                "title": "Jean-Talon Market Tasting",
                "description": "Sample local cheeses, pastries, and seasonal produce.",
                "cost": "20.00",
                "location": "Jean-Talon Market",
                "lat": 45.5350,
                "lon": -73.6150,
                "day": 1,
                "start": time(11, 0),
                "end": time(13, 0),
                "status": "OPEN",
                "votes": (("maya.chen", "YES"), (DEMO_USERNAME, "YES")),
            },
            {
                "title": "Live Jazz in the Plateau",
                "description": "Find a small venue for live music after dinner.",
                "cost": "28.00",
                "location": "Le Plateau-Mont-Royal",
                "lat": 45.5230,
                "lon": -73.5800,
                "day": 1,
                "start": time(20, 30),
                "end": time(22, 30),
                "status": "PENDING",
                "votes": (),
            },
        ),
        "messages": (
            (
                "maya.chen",
                "USER",
                "Welcome to the Montreal trip! I added the walking tour and market as options.",
            ),
            (
                "demo.traveler",
                "USER",
                "The market sounds great. I can help compare food stops nearby.",
            ),
            (
                None,
                "ASSISTANT",
                "The walking tour is on the itinerary. The market tasting is open for votes.",
            ),
            (
                "nina.patel",
                "USER",
                "I would love to finish the day with live music if everyone is up for it.",
            ),
        ),
    },
)


def ensure_user(session, user_name, email):
    user = session.scalar(select(User).where(User.user_name == user_name))
    if user is None:
        user = User(
            user_name=user_name,
            email=email,
            password_hash=hash_password(DEMO_PASSWORD),
        )
        session.add(user)
        session.flush()
    return user


def ensure_membership(session, trip_id, user_id, role):
    member = session.get(TripMember, (trip_id, user_id))
    if member is None:
        session.add(TripMember(trip_id=trip_id, user_id=user_id, role=role))
    else:
        member.role = role


def sync_proposal(session, trip, users, member_names, activity, trip_start):
    proposal = session.scalar(
        select(Proposal).where(
            Proposal.trip_id == trip.trip_id,
            Proposal.title == activity["title"],
        )
    )
    if proposal is None:
        proposal = Proposal(trip_id=trip.trip_id, author_id=users[DEMO_USERNAME].user_id)
        session.add(proposal)

    proposal.title = activity["title"]
    proposal.author_id = users.get(
        activity.get("author", DEMO_USERNAME), users[DEMO_USERNAME]
    ).user_id
    proposal.description = activity["description"]
    proposal.estimated_cost = Decimal(activity["cost"])
    proposal.location = activity["location"]
    proposal.latitude = activity["lat"]
    proposal.longitude = activity["lon"]
    proposal.starts_at = datetime.combine(
        trip_start + timedelta(days=activity["day"]),
        activity["start"],
        tzinfo=ZoneInfo(trip.timezone),
    )
    proposal.ends_at = datetime.combine(
        trip_start + timedelta(days=activity["day"]),
        activity["end"],
        tzinfo=ZoneInfo(trip.timezone),
    )
    proposal.status = activity["status"]
    session.flush()

    itinerary_item = session.scalar(
        select(ItineraryItem).where(ItineraryItem.proposal_id == proposal.proposal_id)
    )
    if proposal.status == "APPROVED":
        if itinerary_item is None:
            session.add(ItineraryItem(proposal_id=proposal.proposal_id, status="ACTIVE"))
        else:
            itinerary_item.status = "ACTIVE"
            itinerary_item.canceled_at = None
    elif itinerary_item is not None:
        session.delete(itinerary_item)

    poll = session.scalar(select(Poll).where(Poll.proposal_id == proposal.proposal_id))
    if proposal.status in {"APPROVED", "REJECTED", "OPEN"}:
        now = datetime.now(UTC)
        is_open = proposal.status == "OPEN"
        opened_at = now - timedelta(hours=2) if is_open else now - timedelta(days=3)
        deadline = now + timedelta(days=2) if is_open else now - timedelta(days=2)
        closed_at = None if is_open else deadline + timedelta(minutes=5)
        outcome = None if is_open else proposal.status
        if poll is None:
            poll = Poll(proposal_id=proposal.proposal_id)
            session.add(poll)
        poll.status = "OPEN" if is_open else "CLOSED"
        poll.opened_at = opened_at
        poll.deadline = deadline
        poll.closed_at = closed_at
        poll.outcome = outcome
        poll.decision = None
        poll.resolved_by_user_id = None
        poll.resolved_at = None
        session.flush()

        voters = set(member_names)
        for user_name in voters:
            eligible = session.get(EligibleVoter, (poll.poll_id, users[user_name].user_id))
            if eligible is None:
                session.add(EligibleVoter(poll_id=poll.poll_id, user_id=users[user_name].user_id))

        seeded_votes = {name: choice for name, choice in activity["votes"]}
        for user_name in voters:
            user_id = users[user_name].user_id
            vote = session.get(Vote, (poll.poll_id, user_id))
            choice = seeded_votes.get(user_name)
            if choice is None:
                if vote is not None:
                    session.delete(vote)
                continue
            stamp = closed_at or now - timedelta(minutes=10)
            if vote is None:
                vote = Vote(poll_id=poll.poll_id, user_id=user_id)
                session.add(vote)
            vote.choice = choice
            vote.updated_at = stamp
            history = session.scalar(
                select(VoteHistory)
                .where(VoteHistory.poll_id == poll.poll_id, VoteHistory.user_id == user_id)
                .order_by(VoteHistory.event_id)
            )
            if history is None:
                history = VoteHistory(poll_id=poll.poll_id, user_id=user_id)
                session.add(history)
            history.choice = choice
            history.updated_at = stamp
    elif poll is not None:
        session.delete(poll)


def sync_shared_chat(session, trip, messages, users):
    chat = session.scalar(
        select(AiChatSession).where(
            AiChatSession.trip_id == trip.trip_id,
            AiChatSession.user_id.is_(None),
        )
    )
    if chat is None:
        chat = AiChatSession(trip_id=trip.trip_id, user_id=None, title=f"{trip.name} planning")
        session.add(chat)
        session.flush()
    else:
        chat.title = f"{trip.name} planning"

    for user_name, role, content in messages:
        user_id = users[user_name].user_id if user_name else None
        message = session.scalar(
            select(AiChatMessage).where(
                AiChatMessage.chat_id == chat.chat_id,
                AiChatMessage.user_id == user_id,
                AiChatMessage.role == role,
                AiChatMessage.content == content,
            )
        )
        if message is None:
            session.add(
                AiChatMessage(
                    chat_id=chat.chat_id,
                    user_id=user_id,
                    role=role,
                    content=content,
                    status="COMPLETED",
                )
            )


def main() -> int:
    if os.getenv("APP_ENV", "development") != "development":
        print("Demo data skipped outside development.")
        return 0

    with SessionLocal.begin() as session:
        users = {name: ensure_user(session, name, email) for name, email in DEMO_USERS}
        today = date.today()

        for trip_spec in DEMO_TRIPS:
            organizer = users[trip_spec["organizer"]]
            start_date = today + timedelta(days=trip_spec["start_offset"])
            trip = session.scalar(
                select(Trip).where(
                    Trip.organizer_id == organizer.user_id,
                    Trip.name == trip_spec["name"],
                    Trip.destination == trip_spec["destination"],
                )
            )
            if trip is None:
                trip = Trip(organizer_id=organizer.user_id)
                session.add(trip)
            trip.name = trip_spec["name"]
            trip.destination = trip_spec["destination"]
            trip.start_date = start_date
            trip.end_date = start_date + timedelta(days=trip_spec["duration"])
            trip.timezone = trip_spec["timezone"]
            session.flush()

            for user_name in trip_spec["members"]:
                role = "ORGANIZER" if user_name == trip_spec["organizer"] else "MEMBER"
                ensure_membership(session, trip.trip_id, users[user_name].user_id, role)

            for activity in trip_spec["activities"]:
                sync_proposal(session, trip, users, trip_spec["members"], activity, start_date)
            sync_shared_chat(session, trip, trip_spec["messages"], users)

    print("Demo accounts, trips, activities, and shared chats are up to date.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
