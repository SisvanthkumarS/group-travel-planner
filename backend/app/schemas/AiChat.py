import math
from datetime import date, datetime
from decimal import Decimal
from typing import Annotated, Literal

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    PrivateAttr,
    StringConstraints,
    ValidationError,
    field_validator,
    model_validator,
)

from backend.app.schemas.activity import ProposalDetails

AiChatDraftKind = Literal["PROPOSAL", "ITINERARY"]
AiChatDraftStatus = Literal["PENDING", "ACCEPTED", "REJECTED"]
AiChatMessageStatus = Literal["PENDING", "GENERATING", "COMPLETED", "FAILED", "CANCELLED"]
AiChatRole = Literal["USER", "ASSISTANT"]


class AiChatCreateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)
    ] = "New chat"


class AiChatSendMessageRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    content: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=4000)]

    @field_validator("content")
    @classmethod
    def reject_nul(cls, value: str) -> str:
        if "\x00" in value:
            raise ValueError("Message cannot contain a null character.")
        return value


class AiChatDraftDecisionRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    decision: Literal["ACCEPT", "REJECT"]


MAX_PLACE_SUMMARY = 600


def _coordinate(value, limit: float) -> float | None:
    if isinstance(value, bool) or not isinstance(value, int | float | str):
        return None
    try:
        number = float(value)
    except ValueError:
        return None
    return number if math.isfinite(number) and -limit <= number <= limit else None


_LATITUDE_KEYS = ("latitude", "lat")
_LONGITUDE_KEYS = ("longitude", "lng", "lon", "long")
_POSITION_KEYS = ("coordinates", "coords", "position", "geo", "location_coordinates")


def _first(values: dict, keys: tuple[str, ...]):
    return next((values[key] for key in keys if values.get(key) is not None), None)


def _position(data: dict) -> tuple[object, object]:
    """The venue's position however the model wrote it: "latitude"/"longitude",
    "lat"/"lng", or a "coordinates" object, [lat, lng] pair or "lat, lng" text."""
    latitude, longitude = _first(data, _LATITUDE_KEYS), _first(data, _LONGITUDE_KEYS)
    if latitude is not None or longitude is not None:
        return latitude, longitude
    nested = _first(data, _POSITION_KEYS)
    if isinstance(nested, dict):
        return _first(nested, _LATITUDE_KEYS), _first(nested, _LONGITUDE_KEYS)
    if isinstance(nested, str):
        nested = nested.split(",")
    if isinstance(nested, list | tuple) and len(nested) == 2:
        return nested[0], nested[1]
    return None, None


class AiChatDraftActivity(ProposalDetails):
    """One drafted activity, with where it is on the map and what the place is."""

    latitude: float | None = Field(default=None, description="Venue latitude, or null.")
    longitude: float | None = Field(default=None, description="Venue longitude, or null.")
    place_summary: str | None = Field(
        default=None,
        description="One or two sentences introducing the place itself, or null.",
    )

    @model_validator(mode="before")
    @classmethod
    def tidy_place(cls, data):
        """Unusable map details are dropped, never a reason to reject the draft."""
        if not isinstance(data, dict):
            return data
        data = dict(data)
        latitude, longitude = _position(data)
        latitude = _coordinate(latitude, 90)
        longitude = _coordinate(longitude, 180)
        # Both or neither; (0, 0) is in the ocean and almost always a placeholder.
        if latitude is None or longitude is None or (latitude == 0 and longitude == 0):
            latitude = longitude = None
        data["latitude"], data["longitude"] = latitude, longitude
        summary = data.get("place_summary")
        summary = " ".join(summary.split()) if isinstance(summary, str) else ""
        if len(summary) > MAX_PLACE_SUMMARY:
            summary = summary[: MAX_PLACE_SUMMARY - 1].rstrip() + "…"
        data["place_summary"] = summary or None
        return data


class AiChatDraftContent(BaseModel):
    model_config = ConfigDict(extra="forbid")

    kind: AiChatDraftKind
    proposals: list[AiChatDraftActivity] = Field(min_length=1, max_length=100)

    @model_validator(mode="after")
    def validate_proposal_count(self):
        if self.kind == "PROPOSAL" and len(self.proposals) != 1:
            raise ValueError("A proposal draft must contain exactly one proposal.")
        if self.kind == "ITINERARY" and len(self.proposals) < 2:
            raise ValueError("An itinerary draft must contain at least two proposals.")
        return self


class AiChatModelReply(BaseModel):
    """Structured output expected from an AI provider."""

    model_config = ConfigDict(extra="forbid")

    content: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1)]
    draft: AiChatDraftContent | None = None
    _draft_rejected: bool = PrivateAttr(default=False)

    @property
    def draft_rejected(self) -> bool:
        return self._draft_rejected

    @model_validator(mode="wrap")
    @classmethod
    def keep_content_without_invalid_draft(cls, data, handler):
        """A malformed draft must not discard an otherwise usable answer."""
        try:
            return handler(data)
        except ValidationError as exc:
            if not isinstance(data, dict) or any(
                error["loc"][:1] != ("draft",) for error in exc.errors(include_input=False)
            ):
                raise
            reply = handler({**data, "draft": None})
            reply._draft_rejected = True
            return reply


class AiChatDraftResponse(AiChatDraftContent):
    model_config = ConfigDict(from_attributes=True)

    draft_id: int
    message_id: int
    status: AiChatDraftStatus
    created_at: datetime
    decided_at: datetime | None
    proposal_ids: list[int]


class AiChatSharedDraftResponse(AiChatDraftResponse):
    asked_by_user_id: int | None = Field(
        description="Author of the original AI question, or null if no longer available."
    )


class AiChatSessionResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    chat_id: int
    trip_id: int
    user_id: int
    title: str
    created_at: datetime
    updated_at: datetime


class AiChatItineraryActivity(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    title: str
    description: str
    location: str
    estimated_cost: Decimal
    starts_at: datetime
    ends_at: datetime


class AiChatContextMember(BaseModel):
    user_id: int
    name: str
    role: Literal["ORGANIZER", "MEMBER"]


class AiChatContextPoll(BaseModel):
    status: Literal["OPEN", "CLOSED", "CANCELED"]
    deadline: datetime
    yes_count: int
    no_count: int
    eligible_count: int


class AiChatContextProposal(AiChatItineraryActivity):
    proposed_by: str | None = Field(description="Author's name, or null after leaving the trip.")
    status: Literal["PENDING", "OPEN", "TIED", "APPROVED", "REJECTED", "WITHDRAWN", "CANCELLED"]
    poll: AiChatContextPoll | None


class AiChatContextResponse(BaseModel):
    current_time: datetime
    name: str
    destination: str
    start_date: date
    end_date: date
    timezone: str
    members: list[AiChatContextMember]
    proposals: list[AiChatContextProposal]
    itinerary: list[AiChatItineraryActivity]


class AiChatMessageResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    message_id: int
    chat_id: int
    role: AiChatRole
    content: str
    status: AiChatMessageStatus
    created_at: datetime
    draft: AiChatDraftResponse | None = None


class AiChatSharedMessageResponse(AiChatMessageResponse):
    draft: AiChatSharedDraftResponse | None = None
    user_id: int | None
    reply_to_message_id: int | None


class AiChatMessagePage(BaseModel):
    messages: list[AiChatMessageResponse]
    next_before_id: int | None


class AiChatSendMessageResponse(BaseModel):
    user_message: AiChatMessageResponse
    assistant_message: AiChatMessageResponse


class AiChatSharedMessagePage(AiChatMessagePage):
    messages: list[AiChatSharedMessageResponse]


class AiChatSharedReply(AiChatSendMessageResponse):
    user_message: AiChatSharedMessageResponse
    assistant_message: AiChatSharedMessageResponse
