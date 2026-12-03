from typing import Annotated

from fastapi import APIRouter, Depends, Path, Request, Response, status
from sqlalchemy.orm import Session

from backend.app.core.database import get_session
from backend.app.core.Geocoder import Geocoder, get_geocoder
from backend.app.schemas.trip import (
    CreateTripRequest,
    TripDetailResponse,
    TripResponse,
    UpdateTripRequest,
)
from backend.app.services.TripService import TripService

router = APIRouter(
    prefix="/trips",
    tags=["Trip Management"],
    responses={
        401: {"description": "Authentication required."},
    },
)


def get_trip_service(
    session: Annotated[Session, Depends(get_session)],
    geocoder: Annotated[Geocoder | None, Depends(get_geocoder)],
) -> TripService:
    return TripService(session, geocoder)


TripServiceDependency = Annotated[TripService, Depends(get_trip_service)]
TripId = Annotated[int, Path(gt=0, description="Trip ID")]


@router.post("", response_model=TripResponse, status_code=status.HTTP_201_CREATED)
def create_trip(
    body: CreateTripRequest,
    request: Request,
    service: TripServiceDependency,
) -> TripResponse:
    return service.create_trip(body, request.state.current_user.user_id)


@router.get(
    "",
    response_model=list[TripResponse],
)
def list_trips(request: Request, service: TripServiceDependency) -> list[TripResponse]:
    return service.list_trips(request.state.current_user.user_id)


@router.get(
    "/{trip_id}",
    response_model=TripDetailResponse,
    responses={
        403: {"description": "Trip membership required."},
        404: {"description": "Trip not found."},
    },
)
def get_trip(
    trip_id: TripId, request: Request, service: TripServiceDependency
) -> TripDetailResponse:
    """Get trip details and the complete member list; trip membership required."""
    return service.get_trip(trip_id, request.state.current_user.user_id)


@router.patch(
    "/{trip_id}",
    response_model=TripResponse,
    responses={
        403: {"description": "Organizer required."},
        404: {"description": "Trip not found."},
        422: {"description": "Invalid update or start_date later than end_date."},
    },
)
def update_trip(
    trip_id: TripId,
    body: UpdateTripRequest,
    request: Request,
    service: TripServiceDependency,
) -> TripResponse:
    """Update supplied trip fields as Organizer; dates must remain valid together."""
    return service.update_trip(trip_id, body, request.state.current_user.user_id)


@router.delete(
    "/{trip_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    responses={
        403: {"description": "Organizer required."},
        404: {"description": "Trip not found."},
    },
)
def delete_trip(trip_id: TripId, request: Request, service: TripServiceDependency) -> Response:
    """Delete a trip as its Organizer; return an empty 204 response."""
    service.delete_trip(trip_id, request.state.current_user.user_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.delete(
    "/{trip_id}/members/{user_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    responses={
        403: {"description": "Membership required, or Organizer required to remove others."},
        404: {"description": "Trip or member not found."},
        409: {"description": "The Organizer cannot leave or be removed."},
    },
)
def remove_member(
    trip_id: TripId,
    user_id: Annotated[int, Path(gt=0, description="Member to remove; your own ID to leave.")],
    request: Request,
    service: TripServiceDependency,
) -> Response:
    """Leave the trip (your own `user_id`) or, as Organizer, remove another member.

    The Organizer cannot leave; delete the trip instead. The person's PENDING
    proposals are withdrawn, and they are taken off the voter list of the trip's
    OPEN polls, so their votes there no longer count. Closed polls, the itinerary
    and chat history stay. They can be invited again later. The removed member
    (or, when someone leaves, the Organizer) is notified.
    """
    service.remove_member(trip_id, user_id, request.state.current_user.user_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
