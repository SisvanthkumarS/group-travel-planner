from datetime import UTC, datetime

from fastapi import HTTPException, status
from fastapi.exceptions import RequestValidationError
from pydantic import ValidationError
from sqlalchemy.orm import Session

from backend.app.core.Geocoder import Geocoder, locate
from backend.app.models import TripMember
from backend.app.models.trip import Trip
from backend.app.repositories.TripRepository import TripRepository
from backend.app.schemas.trip import (
    CreateTripRequest,
    TripDetailResponse,
    TripMemberResponse,
    TripResponse,
    UpdateTripRequest,
)
from backend.app.services.NotificationPublisher import NotificationPublisher


class TripService:
    """Trip business rules and transaction boundaries."""

    def __init__(self, session: Session, geocoder: Geocoder | None = None):
        self.session = session
        self.geocoder = geocoder
        self.repository = TripRepository(session)
        self.notifications = NotificationPublisher(session)
        # The JWT filter's user lookup already opens a transaction in this Session.
        # For writes, commit once on success and rollback on failure. Do not start
        # another session.begin() around an already-active transaction.

    def create_trip(self, request: CreateTripRequest, current_user_id: int) -> TripResponse:
        # Look up the destination before writing, so no lock is held during the request.
        place = locate(self.geocoder, request.destination)
        try:
            trip = Trip(
                name=request.name,
                destination=request.destination,
                start_date=request.start_date,
                end_date=request.end_date,
                timezone=request.timezone,
                organizer_id=current_user_id,
            )
            trip.set_destination_location(place)
            created_trip = self.repository.add(trip)
            trip_member = TripMember(
                trip_id=created_trip.trip_id,
                user_id=current_user_id,
                role="ORGANIZER",
            )
            self.repository.add_member(trip_member)

            # Build the DTO before commit expires the ORM object's attributes.
            response = TripResponse.model_validate(created_trip)
            self.session.commit()  # Persist trip and Organizer membership together.
            return response
        except Exception:
            self.session.rollback()
            raise

    def list_trips(self, current_user_id: int) -> list[TripResponse]:
        trips = self.repository.list_for_user(current_user_id)
        return [TripResponse.model_validate(trip) for trip in trips]

    def update_trip(
        self, trip_id: int, request: UpdateTripRequest, current_user_id: int
    ) -> TripResponse:
        # Look up a new destination before taking the trip lock.
        place = locate(self.geocoder, request.destination) if request.destination else None
        try:
            # Use the same trip-row lock as activity writes. Re-read after waiting
            # so concurrent partial date edits are validated against current data.
            trip = self.repository.find_by_id_for_update(trip_id)
            if trip is None:
                raise HTTPException(status_code=404, detail="Trip not found.")
            if trip.organizer_id != current_user_id:
                raise HTTPException(
                    status_code=403, detail="Only the Organizer can update this trip."
                )

            changes = request.model_dump(exclude_unset=True)
            effective = {field: getattr(trip, field) for field in CreateTripRequest.model_fields}
            try:
                # Reuse create's text, timezone and start/end-date validation,
                # including when only one date is supplied in the PATCH body.
                CreateTripRequest.model_validate(effective | changes)
            except ValidationError as exc:
                errors = [{**error, "loc": ("body", *error["loc"])} for error in exc.errors()]
                raise RequestValidationError(errors, body=changes) from exc

            destination_changed = (
                "destination" in changes and changes["destination"] != trip.destination
            )
            for field, value in changes.items():
                setattr(trip, field, value)
            if destination_changed:
                # Clear the old area when the new destination cannot be found.
                trip.set_destination_location(place)
            saved_trip = self.repository.save(trip)
            response = TripResponse.model_validate(saved_trip)
            self.session.commit()
            return response
        except Exception:
            self.session.rollback()
            raise

    def require_trip_member(
        self, trip_id: int, current_user_id: int, *, lock: bool = False
    ) -> Trip:
        """Verify membership, optionally locking the trip until the caller ends the transaction."""
        if lock:
            trip = self.repository.find_by_id_for_update(trip_id)
        else:
            trip = self.repository.find_by_id(trip_id)
        if trip is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Trip not found.")

        membership = self.repository.find_membership(trip_id, current_user_id)
        if membership is None:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Trip membership required.",
            )

        return trip

    def get_trip(self, trip_id: int, current_user_id: int) -> TripDetailResponse:
        trip = self.require_trip_member(trip_id, current_user_id)
        members = [
            TripMemberResponse(
                user_id=member.user_id,
                user_name=user.user_name,
                role=member.role,
                joined_at=member.joined_at,
            )
            for member, user in self.repository.list_members_with_users(trip_id)
        ]
        return TripDetailResponse(
            **TripResponse.model_validate(trip).model_dump(),
            members=members,
        )

    def remove_member(self, trip_id: int, user_id: int, current_user_id: int) -> None:
        """Leave a trip (your own user_id) or, as Organizer, remove another member."""
        try:
            trip = self.repository.find_by_id_for_update(trip_id)
            if trip is None:
                raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Trip not found.")
            if self.repository.find_membership(trip_id, current_user_id) is None:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN, detail="Trip membership required."
                )
            leaving = user_id == current_user_id
            if not leaving and trip.organizer_id != current_user_id:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Only the Organizer can remove other members.",
                )
            if user_id == trip.organizer_id:
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail="The Organizer cannot leave the trip. Delete the trip instead.",
                )
            target = self.repository.find_membership(trip_id, user_id)
            if target is None:
                raise HTTPException(
                    status_code=status.HTTP_404_NOT_FOUND, detail="Member not found in this trip."
                )
            name = self.repository.user_name(user_id)
            self.repository.remove_member(trip_id, user_id)
            # A person can rejoin and leave again, so each departure is its own event.
            stamp = datetime.now(UTC).strftime("%Y%m%dT%H%M%S%f")
            if leaving:
                self.notifications.publish(
                    event_key=f"trip:{trip_id}:member:{user_id}:left:{stamp}",
                    event_type="MEMBER_LEFT",
                    recipients=[trip.organizer_id],
                    actor_id=current_user_id,
                    trip=trip,
                    title="A traveler left",
                    message=f"{name} left {trip.name}.",
                )
            else:
                self.notifications.publish(
                    event_key=f"trip:{trip_id}:member:{user_id}:removed:{stamp}",
                    event_type="MEMBER_REMOVED",
                    recipients=[user_id],
                    actor_id=current_user_id,
                    trip=trip,
                    title="Removed from a trip",
                    message=f"The organizer removed you from {trip.name}.",
                )
            self.session.commit()
        except Exception:
            self.session.rollback()
            raise

    def delete_trip(self, trip_id: int, current_user_id: int) -> None:
        # Existing foreign-key cascades delete this trip's members and invitations.
        try:
            trip = self.repository.find_by_id(trip_id, lock=True)
            if trip is None:
                raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Trip not found.")
            if trip.organizer_id != current_user_id:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Only the Organizer can delete this trip.",
                )
            self.notifications.publish(
                event_key=f"trip:{trip_id}:deleted",
                event_type="TRIP_DELETED",
                recipients=self.notifications.member_ids(trip_id),
                actor_id=current_user_id,
                trip=trip,
                title="Trip deleted",
                message=f"{trip.name} was deleted by its organizer.",
            )
            self.repository.delete(trip)
            self.session.commit()
        except Exception:
            self.session.rollback()
            raise
