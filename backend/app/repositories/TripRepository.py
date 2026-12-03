from sqlalchemy import delete, select, update
from sqlalchemy.orm import Session

from backend.app.models.activity import EligibleVoter, Poll, Proposal
from backend.app.models.trip import Trip
from backend.app.models.trip_member import TripMember
from backend.app.models.user import User


class TripRepository:
    """Database operations only; the Service owns commit and rollback."""

    def __init__(self, session: Session):
        self.session = session

    def add(self, trip: Trip) -> Trip:
        self.session.add(trip)
        self.session.flush()
        return trip

    def add_member(self, member: TripMember) -> TripMember:
        self.session.add(member)
        self.session.flush()
        return member

    def list_for_user(self, user_id: int) -> list[Trip]:
        statement = (
            select(Trip)
            .join(TripMember, Trip.trip_id == TripMember.trip_id)
            .where(TripMember.user_id == user_id)
            .order_by(Trip.start_date, Trip.trip_id)
        )
        return list(self.session.scalars(statement).all())

    def find_by_id(self, trip_id: int, *, lock=False) -> Trip | None:
        if lock:
            return self.session.scalar(
                select(Trip).where(Trip.trip_id == trip_id).with_for_update()
            )
        return self.session.get(Trip, trip_id)

    def find_by_id_for_update(self, trip_id: int) -> Trip | None:
        statement = (
            select(Trip)
            .where(Trip.trip_id == trip_id)
            .with_for_update()
            .execution_options(populate_existing=True)
        )
        return self.session.scalar(statement)

    def save(self, trip: Trip) -> Trip:
        self.session.flush()
        return trip

    def find_membership(self, trip_id: int, user_id: int) -> TripMember | None:
        statement = select(TripMember).where(
            TripMember.trip_id == trip_id,
            TripMember.user_id == user_id,
        )
        return self.session.scalar(statement)

    def user_name(self, user_id: int) -> str:
        return self.session.scalar(select(User.user_name).where(User.user_id == user_id)) or ""

    def list_members_with_users(self, trip_id: int) -> list[tuple[TripMember, User]]:
        statement = (
            select(TripMember, User)
            .join(User, TripMember.user_id == User.user_id)
            .where(TripMember.trip_id == trip_id)
            .order_by(TripMember.joined_at, TripMember.user_id)
        )
        return [(member, user) for member, user in self.session.execute(statement)]

    def remove_member(self, trip_id: int, user_id: int) -> dict[str, int]:
        """Delete a membership and what only made sense while a member. Caller holds the trip lock.

        The person's PENDING proposals are withdrawn (nobody else may edit or withdraw
        them), and they leave the voter list of the trip's OPEN polls, which also
        removes their uncounted votes there. Closed polls and other history stay.
        """
        withdrawn = self.session.execute(
            update(Proposal)
            .where(
                Proposal.trip_id == trip_id,
                Proposal.author_id == user_id,
                Proposal.status == "PENDING",
            )
            .values(status="WITHDRAWN")
            .execution_options(synchronize_session=False)
        ).rowcount
        open_polls = (
            select(Poll.poll_id)
            .join(Proposal, Proposal.proposal_id == Poll.proposal_id)
            .where(Proposal.trip_id == trip_id, Poll.status == "OPEN")
        )
        # Votes and vote history cascade from eligible_voters in the database.
        dropped = self.session.execute(
            delete(EligibleVoter)
            .where(EligibleVoter.user_id == user_id, EligibleVoter.poll_id.in_(open_polls))
            .execution_options(synchronize_session=False)
        ).rowcount
        self.session.execute(
            delete(TripMember).where(TripMember.trip_id == trip_id, TripMember.user_id == user_id)
        )
        self.session.flush()
        return {"withdrawn_proposals": withdrawn, "left_open_polls": dropped}

    def delete(self, trip: Trip) -> None:
        # The Service commits; database cascades delete members and invitations.
        self.session.delete(trip)
        self.session.flush()
