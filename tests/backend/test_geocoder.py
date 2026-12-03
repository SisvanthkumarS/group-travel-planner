import json
import logging

import httpx
import pytest

from backend.app.core import Geocoder as geocoder_module
from backend.app.core.config import Settings
from backend.app.core.Geocoder import GeocodedPlace, NominatimGeocoder, locate
from backend.app.models.trip import Trip

NYC = {
    "lat": "40.7127281",
    "lon": "-74.0060152",
    "boundingbox": ["40.4765780", "40.9176300", "-74.2588430", "-73.7002330"],
    "display_name": "City of New York, New York, United States",
}


def geocoder(handler, requests=None):
    def respond(request):
        if requests is not None:
            requests.append(request)
        return handler(request)

    return NominatimGeocoder(
        "https://nominatim.example/",
        "TestAgent/1.0 (+https://example.com)",
        5,
        min_interval_seconds=0,
        transport=httpx.MockTransport(respond),
    )


def test_nominatim_request_and_parsing():
    requests = []
    place = geocoder(lambda r: httpx.Response(200, json=[NYC]), requests).geocode(
        "New York City"
    )
    assert place == GeocodedPlace(
        latitude=40.7127281,
        longitude=-74.0060152,
        south=40.476578,
        west=-74.258843,
        north=40.91763,
        east=-73.700233,
    )
    request = requests[0]
    assert request.url.host == "nominatim.example"
    assert request.url.path == "/search"
    assert dict(request.url.params) == {
        "q": "New York City",
        "format": "jsonv2",
        "limit": "1",
    }
    assert request.headers["User-Agent"] == "TestAgent/1.0 (+https://example.com)"


def test_no_match_returns_none():
    assert geocoder(lambda r: httpx.Response(200, json=[])).geocode("asdsadd") is None


@pytest.mark.parametrize(
    "handler",
    [
        lambda r: httpx.Response(503),
        lambda r: httpx.Response(200, text="<html>"),
        lambda r: httpx.Response(200, json=[{"lat": "x"}]),
        lambda r: (_ for _ in ()).throw(httpx.ConnectTimeout("secret destination")),
    ],
)
def test_locate_turns_failures_into_none_without_logging_input(handler, caplog):
    caplog.set_level(logging.WARNING)
    assert locate(geocoder(handler), "secret destination") is None
    assert "Destination geocoding failed" in caplog.text
    assert "secret destination" not in caplog.text


def test_locate_rejects_an_inconsistent_area():
    bad = dict(NYC, boundingbox=["41", "40", "-74", "-73"])
    assert locate(geocoder(lambda r: httpx.Response(200, json=[bad])), "NYC") is None


def test_requests_are_spaced_by_the_minimum_interval(monkeypatch):
    clock = iter([100.0, 100.0, 100.2, 100.2])
    slept = []
    monkeypatch.setattr(geocoder_module.NominatimGeocoder, "_last_request", 0.0)
    monkeypatch.setattr(geocoder_module.time, "monotonic", lambda: next(clock))
    monkeypatch.setattr(geocoder_module.time, "sleep", slept.append)
    service = NominatimGeocoder(
        "https://nominatim.example",
        "TestAgent",
        5,
        transport=httpx.MockTransport(lambda r: httpx.Response(200, json=[])),
    )
    service.geocode("a")
    service.geocode("b")
    assert slept == [pytest.approx(0.8)]


def test_geocoding_is_off_by_default_and_configurable(monkeypatch):
    assert Settings(_env_file=None).geocoding_enabled is False
    monkeypatch.setattr(
        geocoder_module, "get_settings", lambda: Settings(_env_file=None)
    )
    assert geocoder_module.get_geocoder() is None
    enabled = Settings(_env_file=None, geocoding_enabled=True)
    monkeypatch.setattr(geocoder_module, "get_settings", lambda: enabled)
    assert isinstance(geocoder_module.get_geocoder(), NominatimGeocoder)


def test_trip_location_round_trip():
    trip = Trip()
    trip.set_destination_location(
        GeocodedPlace(latitude=1, longitude=2, south=0, west=1, north=3, east=4)
    )
    assert trip.destination_location == {
        "latitude": 1,
        "longitude": 2,
        "south": 0,
        "west": 1,
        "north": 3,
        "east": 4,
    }
    trip.set_destination_location(None)
    assert trip.destination_location is None
    assert json.dumps(trip.destination_location) == "null"
