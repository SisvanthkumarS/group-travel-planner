from typing import Annotated

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from backend.app.core.database import get_session
from backend.app.core.DestinationSuggester import (
    DestinationSuggester,
    get_destination_suggester,
)
from backend.app.schemas.destination import DestinationSuggestionResponse
from backend.app.services.DestinationService import DestinationService

router = APIRouter(
    tags=["Destinations"],
    responses={401: {"description": "Authentication required."}},
)


def get_destination_service(
    session: Annotated[Session, Depends(get_session)],
    suggester: Annotated[DestinationSuggester | None, Depends(get_destination_suggester)],
) -> DestinationService:
    return DestinationService(session, suggester)


@router.get(
    "/destinations/suggestions",
    response_model=list[DestinationSuggestionResponse],
)
def suggest_destinations(
    service: Annotated[DestinationService, Depends(get_destination_service)],
    q: Annotated[str, Query(min_length=2, max_length=100)],
    limit: Annotated[int, Query(ge=1, le=10)] = 6,
):
    """Places to offer while a traveler types a trip destination.

    Cities that have saved attractions come first, then OpenStreetMap places
    (cities, regions and countries) when map search is enabled. Put the chosen
    `label` in the destination field. Never fails because map search is down.
    """
    return service.suggest(q, limit)
