from typing import Literal

from pydantic import BaseModel, Field


class DestinationSuggestionResponse(BaseModel):
    label: str = Field(description='Text to put in the destination field, e.g. "Paris, France".')
    name: str = Field(description='The place itself, e.g. "Paris".')
    country: str | None
    source: Literal["map", "attractions"] = Field(
        description="map: OpenStreetMap search; attractions: a city with saved attractions."
    )
