"""Turn a trip destination into a map position with OpenStreetMap Nominatim.

Nominatim's public service is free under its usage policy: identify the
application with a User-Agent, send at most one request per second, and cache
results. Trips store the result, so each destination is looked up once.
https://operations.osmfoundation.org/policies/nominatim/
"""

import logging
import threading
import time
from dataclasses import dataclass
from typing import Protocol

import httpx

from backend.app.core.config import get_settings

logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class GeocodedPlace:
    latitude: float
    longitude: float
    south: float
    west: float
    north: float
    east: float


class Geocoder(Protocol):
    def geocode(self, query: str) -> GeocodedPlace | None:
        """Return the best match, or None when nothing matches. May raise on failure."""
        ...


class NominatimGeocoder:
    _lock = threading.Lock()
    _last_request = 0.0

    def __init__(
        self,
        base_url: str,
        user_agent: str,
        timeout_seconds: float,
        *,
        min_interval_seconds: float = 1.0,
        transport: httpx.BaseTransport | None = None,
    ):
        self._base_url = base_url.rstrip("/")
        self._user_agent = user_agent
        self._timeout = timeout_seconds
        self._min_interval = min_interval_seconds
        self._transport = transport

    def _wait_turn(self) -> None:
        # One request per second per process, as the usage policy requires.
        with NominatimGeocoder._lock:
            wait = NominatimGeocoder._last_request + self._min_interval - time.monotonic()
            if wait > 0:
                time.sleep(wait)
            NominatimGeocoder._last_request = time.monotonic()

    def geocode(self, query: str) -> GeocodedPlace | None:
        self._wait_turn()
        with httpx.Client(
            timeout=self._timeout,
            headers={"User-Agent": self._user_agent, "Accept-Language": "en"},
            transport=self._transport,
        ) as client:
            response = client.get(
                f"{self._base_url}/search",
                params={"q": query, "format": "jsonv2", "limit": 1},
            )
            response.raise_for_status()
            results = response.json()
        if not isinstance(results, list) or not results:
            return None
        best = results[0]
        south, north, west, east = (float(value) for value in best["boundingbox"])
        return GeocodedPlace(
            latitude=float(best["lat"]),
            longitude=float(best["lon"]),
            south=south,
            west=west,
            north=north,
            east=east,
        )


def get_geocoder() -> Geocoder | None:
    settings = get_settings()
    if not settings.geocoding_enabled:
        return None
    return NominatimGeocoder(
        str(settings.nominatim_url),
        settings.geocoding_user_agent,
        settings.geocoding_timeout_seconds,
    )


def locate(geocoder: Geocoder | None, destination: str) -> GeocodedPlace | None:
    """Best effort: a lookup failure must never block creating or editing a trip."""
    if geocoder is None:
        return None
    try:
        place = geocoder.geocode(destination)
    except Exception as exc:
        # Log only the failure type; the destination is user-entered text.
        logger.warning("Destination geocoding failed (%s).", type(exc).__name__)
        return None
    valid = place is not None and (
        -90 <= place.south <= place.latitude <= place.north <= 90
        and -180 <= place.west <= 180
        and -180 <= place.east <= 180
        and -180 <= place.longitude <= 180
    )
    if place is not None and not valid:
        logger.warning("Destination geocoding returned an invalid area.")
    return place if valid else None
