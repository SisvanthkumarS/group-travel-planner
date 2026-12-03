"""iCalendar (RFC 5545) export, readable by Apple, Google and Outlook calendars.

Times are written in UTC ("...Z"), so no VTIMEZONE block is needed: every
calendar app shows each activity at the right moment in the viewer's own zone.
"""

import re
from collections.abc import Iterable
from dataclasses import dataclass
from datetime import UTC, datetime
from decimal import Decimal
from urllib.parse import quote

PRODUCT_ID = "-//Group Travel Planner//Itinerary//EN"
UID_DOMAIN = "group-travel-planner"
_MAX_OCTETS = 75


@dataclass(frozen=True)
class CalendarEvent:
    uid: str
    starts_at: datetime
    ends_at: datetime
    title: str
    location: str
    description: str
    estimated_cost: Decimal
    latitude: float | None = None
    longitude: float | None = None


def escape_text(value: str) -> str:
    """TEXT value escaping: backslash, semicolon, comma and line breaks."""
    value = value.replace("\\", "\\\\").replace(";", "\\;").replace(",", "\\,")
    return re.sub(r"\r\n|\r|\n", r"\\n", value)


def fold(line: str) -> str:
    """Split a content line into 75-octet pieces without breaking a UTF-8 character."""
    pieces: list[str] = []
    current, size = "", 0
    for char in line:
        width = len(char.encode("utf-8"))
        # Continuation lines start with a space, which counts toward their 75 octets.
        limit = _MAX_OCTETS if not pieces else _MAX_OCTETS - 1
        if size + width > limit:
            pieces.append(current)
            current, size = "", 0
        current += char
        size += width
    pieces.append(current)
    return "\r\n ".join(pieces)


def utc_stamp(moment: datetime) -> str:
    return moment.astimezone(UTC).strftime("%Y%m%dT%H%M%SZ")


def _cost_line(cost: Decimal) -> str:
    if cost == 0:
        return "Estimated cost: free"
    return f"Estimated cost: ${cost:,.2f} per traveler"


def build_calendar(
    *,
    name: str,
    timezone: str,
    events: Iterable[CalendarEvent],
    now: datetime,
) -> str:
    lines = [
        "BEGIN:VCALENDAR",
        "VERSION:2.0",
        f"PRODID:{PRODUCT_ID}",
        "CALSCALE:GREGORIAN",
        "METHOD:PUBLISH",
        f"X-WR-CALNAME:{escape_text(name)}",
        f"X-WR-TIMEZONE:{timezone}",
    ]
    stamp = utc_stamp(now)
    for event in events:
        description = "\n\n".join(
            part for part in (event.description.strip(), _cost_line(event.estimated_cost)) if part
        )
        lines += [
            "BEGIN:VEVENT",
            f"UID:{event.uid}",
            f"DTSTAMP:{stamp}",
            f"DTSTART:{utc_stamp(event.starts_at)}",
            f"DTEND:{utc_stamp(event.ends_at)}",
            f"SUMMARY:{escape_text(event.title)}",
            f"LOCATION:{escape_text(event.location)}",
            f"DESCRIPTION:{escape_text(description)}",
        ]
        if event.latitude is not None and event.longitude is not None:
            lines.append(f"GEO:{event.latitude:.6f};{event.longitude:.6f}")
        lines += ["STATUS:CONFIRMED", "TRANSP:OPAQUE", "END:VEVENT"]
    lines.append("END:VCALENDAR")
    return "".join(f"{fold(line)}\r\n" for line in lines)


def calendar_filename(trip_name: str) -> str:
    slug = re.sub(r"[^A-Za-z0-9]+", "-", trip_name).strip("-").lower()[:60].strip("-")
    return f"{slug or 'trip'}-itinerary.ics"


def content_disposition(trip_name: str) -> str:
    """ASCII filename for old clients, plus the UTF-8 trip name for modern ones."""
    readable = f"{trip_name.strip() or 'Trip'} itinerary.ics"
    return (
        f'attachment; filename="{calendar_filename(trip_name)}"; '
        f"filename*=UTF-8''{quote(readable, safe='')}"
    )
