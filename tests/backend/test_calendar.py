from datetime import UTC, datetime, timedelta, timezone
from decimal import Decimal

from backend.app.core.Calendar import (
    CalendarEvent,
    build_calendar,
    calendar_filename,
    content_disposition,
    escape_text,
    fold,
)

NOW = datetime(2030, 7, 1, 12, 0, tzinfo=UTC)


def event(**changes):
    values = {
        "uid": "itinerary-1@group-travel-planner",
        "starts_at": datetime(2030, 7, 2, 10, 0, tzinfo=timezone(timedelta(hours=-4))),
        "ends_at": datetime(2030, 7, 2, 12, 30, tzinfo=timezone(timedelta(hours=-4))),
        "title": "Museum, then lunch; maybe",
        "location": "9/11 Memorial & Museum",
        "description": "Bring tickets\nMeet at gate",
        "estimated_cost": Decimal("1234.5"),
        "latitude": 40.7115,
        "longitude": -74.0134,
    }
    return CalendarEvent(**values | changes)


def unfold(text):
    return text.replace("\r\n ", "")


def test_calendar_structure_times_and_escaping():
    text = build_calendar(
        name="Summer, NYC", timezone="America/New_York", events=[event()], now=NOW
    )
    assert text.startswith("BEGIN:VCALENDAR\r\nVERSION:2.0\r\n")
    assert text.endswith("END:VCALENDAR\r\n")
    assert "\n" not in text.replace("\r\n", "")  # Only CRLF line endings.
    lines = unfold(text).split("\r\n")
    assert "X-WR-CALNAME:Summer\\, NYC" in lines
    assert "X-WR-TIMEZONE:America/New_York" in lines
    assert "UID:itinerary-1@group-travel-planner" in lines
    assert "DTSTAMP:20300701T120000Z" in lines
    assert "DTSTART:20300702T140000Z" in lines  # 10:00 at UTC-4.
    assert "DTEND:20300702T163000Z" in lines
    assert "SUMMARY:Museum\\, then lunch\\; maybe" in lines
    assert "LOCATION:9/11 Memorial & Museum" in lines
    assert (
        "DESCRIPTION:Bring tickets\\nMeet at gate\\n\\n"
        "Estimated cost: $1\\,234.50 per traveler"
    ) in lines
    assert "GEO:40.711500;-74.013400" in lines
    assert lines.count("BEGIN:VEVENT") == lines.count("END:VEVENT") == 1


def test_free_activity_without_coordinates_and_empty_calendar():
    text = build_calendar(
        name="T",
        timezone="UTC",
        events=[event(estimated_cost=Decimal(0), latitude=None, longitude=None)],
        now=NOW,
    )
    assert "Estimated cost: free" in unfold(text)
    assert "GEO:" not in text
    empty = build_calendar(name="T", timezone="UTC", events=[], now=NOW)
    assert "BEGIN:VEVENT" not in empty and empty.endswith("END:VCALENDAR\r\n")


def test_escape_and_fold_long_unicode_lines():
    assert escape_text("a\\b;c,d\r\ne\rf") == "a\\\\b\\;c\\,d\\ne\\nf"
    line = "SUMMARY:" + "长城一日游" * 20
    folded = fold(line)
    pieces = folded.split("\r\n")
    assert all(len(piece.encode("utf-8")) <= 75 for piece in pieces)
    assert all(piece.startswith(" ") for piece in pieces[1:])
    assert folded.replace("\r\n ", "") == line
    assert fold("short") == "short"


def test_filenames():
    assert calendar_filename("Summer in NYC!") == "summer-in-nyc-itinerary.ics"
    assert calendar_filename("东京之旅") == "trip-itinerary.ics"
    header = content_disposition("东京之旅")
    assert header.startswith('attachment; filename="trip-itinerary.ics"; ')
    assert "filename*=UTF-8''%E4%B8%9C%E4%BA%AC" in header
