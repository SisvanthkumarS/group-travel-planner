from collections import defaultdict
from collections.abc import Sequence
from datetime import UTC, datetime
from functools import wraps
from zoneinfo import ZoneInfo

from fastapi import HTTPException
from sqlalchemy.orm import Session

from backend.app.core.Calendar import UID_DOMAIN, CalendarEvent, build_calendar
from backend.app.models import EligibleVoter, ItineraryItem, Poll, Proposal, Vote, VoteHistory
from backend.app.models.trip import Trip
from backend.app.repositories.ActivityRepository import ActivityRepository
from backend.app.schemas.activity import (
    CreateProposalRequest,
    ItineraryItemResponse,
    LocatedProposal,
    OpenPollRequest,
    PollResolution,
    PollResponse,
    ProposalDetails,
    ProposalResponse,
    ResolvePollRequest,
    UpdateProposalRequest,
    VoteRequest,
    VoteResponse,
)
from backend.app.services.AttractionService import AttractionService
from backend.app.services.NotificationPublisher import NotificationPublisher


def transaction(method):
    @wraps(method)
    def wrapped(self, *args, **kwargs):
        try:
            response = method(self, *args, **kwargs)
            self.session.commit()
            return response
        except Exception:
            self.session.rollback()
            raise

    return wrapped


class ActivityService:
    def __init__(self, session: Session):
        self.session = session
        self.repository = ActivityRepository(session)
        self.notifications = NotificationPublisher(session)

    def _notify_result(self, trip, proposal, *, actor_id=None):
        tied = proposal.status == "TIED"
        approved = proposal.status == "APPROVED"
        self.notifications.publish(
            event_key=f"proposal:{proposal.proposal_id}:{proposal.status}",
            event_type="POLL_TIED" if tied else f"ACTIVITY_{proposal.status}",
            recipients=[trip.organizer_id] if tied else self.repository.member_ids(trip.trip_id),
            actor_id=actor_id,
            trip=trip,
            title="Poll needs your decision" if tied else f"Activity {proposal.status.lower()}",
            message=(
                f"The poll for {proposal.title} in {trip.name} is tied. Please decide the outcome."
                if tied
                else f"{proposal.title} in {trip.name} was {proposal.status.lower()}."
                + (" It has been added to the itinerary." if approved else "")
            ),
            proposal_id=proposal.proposal_id,
        )

    @staticmethod
    def _invalid(field, message):
        raise HTTPException(
            422,
            detail=[
                {
                    "loc": ["body", field],
                    "msg": message,
                    "type": "value_error",
                }
            ],
        )

    def _trip(self, trip_id, user_id, *, organizer=False):
        trip = self.repository.trip(trip_id, lock=True)
        if trip is None:
            raise HTTPException(404, "Trip not found.")
        if organizer:
            if trip.organizer_id != user_id:
                raise HTTPException(403, "Trip organizer required.")
        elif not self.repository.is_member(trip_id, user_id):
            raise HTTPException(403, "Trip membership required.")
        return trip

    def _proposal(self, proposal_id, user_id, *, organizer=False):
        proposal = self.repository.proposal(proposal_id)
        if proposal is None:
            raise HTTPException(404, "Proposal not found.")
        self._trip(proposal.trip_id, user_id, organizer=organizer)
        # Refresh after acquiring the trip lock: a competing request may have committed.
        proposal = self.repository.proposal(proposal_id)
        if proposal is None:
            raise HTTPException(404, "Proposal not found.")
        return proposal

    def _poll(self, poll_id, user_id, *, organizer=False):
        poll = self.repository.poll(poll_id)
        if poll is None:
            raise HTTPException(404, "Poll not found.")
        proposal = self._proposal(poll.proposal_id, user_id, organizer=organizer)
        poll = self.repository.poll(poll_id)
        if poll is None:
            raise HTTPException(404, "Poll not found.")
        return poll, proposal

    def _poll_responses(self, polls):
        if not polls:
            return {}
        ids = [poll.poll_id for poll in polls]
        voters, votes, history = defaultdict(list), defaultdict(list), defaultdict(list)
        for voter in self.repository.eligible_voters(ids):
            voters[voter.poll_id].append(voter.user_id)
        for vote in self.repository.votes(ids):
            votes[vote.poll_id].append(VoteResponse.model_validate(vote))
        for event in self.repository.history(ids):
            history[event.poll_id].append(VoteResponse.model_validate(event))
        responses = {}
        for poll in polls:
            current = votes[poll.poll_id]
            yes = sum(vote.choice == "YES" for vote in current)
            resolution = None
            if poll.decision is not None:
                resolution = PollResolution(
                    decision=poll.decision,
                    resolved_by_user_id=poll.resolved_by_user_id,
                    resolved_at=poll.resolved_at,
                )
            responses[poll.proposal_id] = PollResponse(
                poll_id=poll.poll_id,
                proposal_id=poll.proposal_id,
                status=poll.status,
                deadline=poll.deadline,
                opened_at=poll.opened_at,
                closed_at=poll.closed_at,
                outcome=poll.outcome,
                eligible_voter_ids=voters[poll.poll_id],
                votes=current,
                voting_history=history[poll.poll_id],
                resolution=resolution,
                yes_count=yes,
                no_count=len(current) - yes,
                total_votes=len(current),
            )
        return responses

    def _responses(self, proposals):
        polls = self._poll_responses(self.repository.polls([p.proposal_id for p in proposals]))
        return [
            ProposalResponse.model_validate(p).model_copy(update={"poll": polls.get(p.proposal_id)})
            for p in proposals
        ]

    @transaction
    def create_proposal(self, trip_id: int, body: CreateProposalRequest, user_id: int):
        trip = self._trip(trip_id, user_id)
        proposal = self.add_pending_proposals(trip, [self._locate(body)], user_id)[0]
        return ProposalResponse.model_validate(proposal)

    def _locate(self, body: CreateProposalRequest) -> LocatedProposal:
        values = body.model_dump(exclude={"attraction_id"})
        if body.attraction_id is None:
            for field in ("title", "description", "estimated_cost", "location"):
                if values[field] is None:
                    self._invalid(field, "Field required unless attraction_id is supplied.")
            return LocatedProposal.model_validate(values)

        attraction = AttractionService(self.session).active_for_proposal(body.attraction_id)
        if attraction is None:
            self._invalid("attraction_id", "Attraction not found or no longer available.")
        if body.location is not None and body.location != attraction.name.strip():
            self._invalid(
                "location",
                "location must match the selected attraction; "
                "omit attraction_id to use a custom place.",
            )
        defaults = {
            "title": attraction.name,
            "description": attraction.summary,
            "estimated_cost": attraction.typical_cost or 0,
        }
        for field, default in defaults.items():
            if values[field] is None:
                values[field] = default
        return LocatedProposal.model_validate(
            values
            | {
                "location": attraction.name,
                # Snapshot: later attraction edits do not move existing proposals.
                "latitude": attraction.latitude,
                "longitude": attraction.longitude,
                "attraction_id": attraction.attraction_id,
                "place_summary": attraction.summary,
            }
        )

    def add_pending_proposals(
        self, trip: Trip, bodies: Sequence[ProposalDetails], user_id: int
    ) -> list[Proposal]:
        """Validate and flush a batch. The caller must authorize and lock the trip."""
        now = datetime.now(UTC)
        proposals = [self._pending_proposal(trip, body, user_id, now) for body in bodies]
        self.validate_proposal_capacity(trip.trip_id, len(proposals))
        proposals = [self.repository.add(proposal) for proposal in proposals]
        for proposal in proposals:
            self.notifications.publish(
                event_key=f"proposal:{proposal.proposal_id}:created",
                event_type="PROPOSAL_CREATED",
                recipients=[trip.organizer_id],
                actor_id=user_id,
                trip=trip,
                title="New activity proposal",
                message=f"{proposal.title} was proposed for {trip.name}.",
                proposal_id=proposal.proposal_id,
            )
        return proposals

    def validate_proposal_capacity(self, trip_id: int, count: int) -> None:
        if self.repository.proposal_count(trip_id) + count > 100:
            raise HTTPException(409, "Trip has reached its limit of 100 proposals.")

    def validate_proposal_schedule(self, trip: Trip, body: ProposalDetails, now: datetime) -> None:
        if body.starts_at <= now:
            self._invalid("starts_at", "starts_at must be later than the current time.")
        trip_timezone = ZoneInfo(trip.timezone)
        if not trip.start_date <= body.starts_at.astimezone(trip_timezone).date() <= trip.end_date:
            self._invalid(
                "starts_at",
                "Activity start must fall within the travel dates in the trip's timezone.",
            )
        if not trip.start_date <= body.ends_at.astimezone(trip_timezone).date() <= trip.end_date:
            self._invalid(
                "ends_at", "Activity end must fall within the travel dates in the trip's timezone."
            )

    def _pending_proposal(
        self, trip: Trip, body: ProposalDetails, user_id: int, now: datetime
    ) -> Proposal:
        self.validate_proposal_schedule(trip, body, now)
        return Proposal(
            **body.model_dump(exclude={"starts_at", "ends_at"}),
            starts_at=body.starts_at.astimezone(UTC),
            ends_at=body.ends_at.astimezone(UTC),
            trip_id=trip.trip_id,
            author_id=user_id,
            status="PENDING",
        )

    @transaction
    def list_proposals(self, trip_id: int, user_id: int):
        self._trip(trip_id, user_id)
        return self._responses(self.repository.proposals(trip_id))

    @transaction
    def update_proposal(self, proposal_id: int, body: UpdateProposalRequest, user_id: int):
        """Author only, while PENDING and before any poll: replace the proposal's details."""
        proposal = self._proposal(proposal_id, user_id)
        if proposal.author_id != user_id:
            raise HTTPException(403, "Only the proposal author can edit it.")
        if proposal.status != "PENDING" or self.repository.polls([proposal_id]):
            raise HTTPException(
                409, "Only a PENDING proposal can be edited, before a poll is opened."
            )
        located = self._locate(body)
        if located.attraction_id is None and located.location == proposal.location:
            # Same typed place: keep its introduction (e.g. from an AI draft).
            located = located.model_copy(update={"place_summary": proposal.place_summary})
        trip = self.repository.trip(proposal.trip_id)
        self.validate_proposal_schedule(trip, located, datetime.now(UTC))
        for field, value in located.model_dump(exclude={"starts_at", "ends_at"}).items():
            setattr(proposal, field, value)
        proposal.starts_at = located.starts_at.astimezone(UTC)
        proposal.ends_at = located.ends_at.astimezone(UTC)
        self.session.flush()
        return self._responses([proposal])[0]

    @transaction
    def withdraw(self, proposal_id: int, user_id: int):
        proposal = self._proposal(proposal_id, user_id)
        if proposal.author_id != user_id:
            raise HTTPException(403, "Only the proposal author can withdraw it.")
        if proposal.status not in ("PENDING", "OPEN"):
            raise HTTPException(409, "Only PENDING or OPEN proposals can be withdrawn.")
        polls = self.repository.polls([proposal_id])
        now = datetime.now(UTC)
        if polls:
            poll = polls[0]
            if poll.status != "OPEN" or poll.deadline <= now:
                raise HTTPException(409, "Poll has already closed or reached its deadline.")
            poll.status, poll.closed_at = "CANCELED", now
        proposal.status = "WITHDRAWN"
        self.session.flush()
        return self._responses([proposal])[0]

    @transaction
    def open_poll(self, proposal_id: int, body: OpenPollRequest, user_id: int):
        proposal = self._proposal(proposal_id, user_id, organizer=True)
        if proposal.status != "PENDING" or self.repository.polls([proposal_id]):
            raise HTTPException(409, "Proposal must be PENDING and have no existing poll.")
        now = datetime.now(UTC)
        if not now < body.deadline < proposal.starts_at:
            self._invalid("deadline", "deadline must be after now and before the activity start.")
        poll = self.repository.add(
            Poll(
                proposal_id=proposal_id,
                deadline=body.deadline,
                opened_at=now,
                status="OPEN",
            )
        )
        voters = self.repository.member_ids(proposal.trip_id)
        for user in voters:
            self.session.add(EligibleVoter(poll_id=poll.poll_id, user_id=user))
        proposal.status = "OPEN"
        self.session.flush()
        trip = self.repository.trip(proposal.trip_id)
        self.notifications.publish(
            event_key=f"poll:{poll.poll_id}:opened",
            event_type="POLL_OPENED",
            recipients=voters,
            actor_id=user_id,
            trip=trip,
            title="Voting is open",
            message=f"Vote on {proposal.title} in {trip.name} before {poll.deadline.isoformat()}.",
            proposal_id=proposal.proposal_id,
        )
        return self._poll_responses([poll])[proposal_id]

    @transaction
    def vote(self, poll_id: int, body: VoteRequest, user_id: int):
        poll, proposal = self._poll(poll_id, user_id)
        if not self.repository.eligible(poll_id, user_id):
            raise HTTPException(
                403, "You were not recorded as an eligible voter when this poll opened."
            )
        now = datetime.now(UTC)
        if poll.status != "OPEN" or proposal.status != "OPEN" or now >= poll.deadline:
            raise HTTPException(409, "Voting has closed or the deadline has been reached.")
        vote = self.repository.vote(poll_id, user_id)
        if vote is not None and vote.choice == body.choice:
            return VoteResponse.model_validate(vote)
        if vote is None:
            vote = Vote(poll_id=poll_id, user_id=user_id)
            self.session.add(vote)
        vote.choice, vote.updated_at = body.choice, now
        self.session.add(
            VoteHistory(
                poll_id=poll_id,
                user_id=user_id,
                choice=body.choice,
                updated_at=now,
            )
        )
        self.session.flush()
        return VoteResponse.model_validate(vote)

    def _approve(self, proposal):
        proposal.status = "APPROVED"
        self.session.add(ItineraryItem(proposal_id=proposal.proposal_id, status="ACTIVE"))

    @transaction
    def resolve(self, poll_id: int, body: ResolvePollRequest, user_id: int):
        poll, proposal = self._poll(poll_id, user_id, organizer=True)
        if poll.status != "CLOSED" or proposal.status != "TIED" or poll.decision is not None:
            raise HTTPException(409, "Only an unresolved tied proposal can be resolved.")
        poll.decision, poll.resolved_by_user_id = body.decision, user_id
        poll.resolved_at = datetime.now(UTC)
        if body.decision == "APPROVE":
            self._approve(proposal)
        else:
            proposal.status = "REJECTED"
        self.session.flush()
        self._notify_result(self.repository.trip(proposal.trip_id), proposal, actor_id=user_id)
        return self._responses([proposal])[0]

    @transaction
    def itinerary(self, trip_id: int, user_id: int):
        self._trip(trip_id, user_id)
        return [
            ItineraryItemResponse(
                item_id=item.item_id,
                trip_id=trip_id,
                proposal_id=proposal.proposal_id,
                title=proposal.title,
                description=proposal.description,
                location=proposal.location,
                latitude=proposal.latitude,
                longitude=proposal.longitude,
                attraction_id=proposal.attraction_id,
                place_summary=proposal.place_summary,
                estimated_cost=proposal.estimated_cost,
                starts_at=proposal.starts_at,
                ends_at=proposal.ends_at,
                status=item.status,
            )
            for item, proposal in self.repository.itinerary(trip_id)
        ]

    @transaction
    def itinerary_calendar(self, trip_id: int, user_id: int) -> tuple[str, str]:
        """The active itinerary as an iCalendar file: (trip name, calendar text)."""
        trip = self._trip(trip_id, user_id)
        events = [
            CalendarEvent(
                # Stable per activity, so importing again updates instead of duplicating.
                uid=f"itinerary-{item.item_id}@{UID_DOMAIN}",
                starts_at=proposal.starts_at,
                ends_at=proposal.ends_at,
                title=proposal.title,
                location=proposal.location,
                description=proposal.description,
                estimated_cost=proposal.estimated_cost,
                latitude=proposal.latitude,
                longitude=proposal.longitude,
            )
            for item, proposal in self.repository.itinerary(trip_id)
        ]
        calendar = build_calendar(
            name=trip.name, timezone=trip.timezone, events=events, now=datetime.now(UTC)
        )
        return trip.name, calendar

    @transaction
    def cancel(self, trip_id: int, item_id: int, user_id: int):
        trip = self._trip(trip_id, user_id, organizer=True)
        item = self.repository.item(trip_id, item_id)
        if item is None:
            raise HTTPException(404, "Itinerary item not found in this trip.")
        if item.status == "ACTIVE":
            item.status, item.canceled_at = "CANCELLED", datetime.now(UTC)
            proposal = self.repository.proposal(item.proposal_id)
            proposal.status = "CANCELLED"
            self.session.flush()
            self.notifications.publish(
                event_key=f"itinerary:{item_id}:cancelled",
                event_type="ACTIVITY_CANCELLED",
                recipients=self.repository.member_ids(trip_id),
                actor_id=user_id,
                trip=trip,
                title="Itinerary activity canceled",
                message=f"{proposal.title} was canceled in {trip.name}.",
                proposal_id=proposal.proposal_id,
            )

    @transaction
    def close_due_for_trip(self, trip_id: int):
        """Internal scheduler entry point; safe across processes and repeated scans."""
        trip = self.repository.trip(trip_id, lock=True, skip_locked=True)
        if trip is None:
            return 0
        now = datetime.now(UTC)
        due = self.repository.due_polls(trip_id, now)
        for poll, proposal in due:
            votes = self.repository.votes([poll.poll_id])
            yes = sum(vote.choice == "YES" for vote in votes)
            no = len(votes) - yes
            poll.status, poll.closed_at = "CLOSED", now
            if yes > no:
                poll.outcome = "APPROVED"
                self._approve(proposal)
            elif yes == no and yes > 0:
                poll.outcome = proposal.status = "TIED"
            else:
                poll.outcome = proposal.status = "REJECTED"
            self._notify_result(trip, proposal)
        self.session.flush()
        return len(due)
