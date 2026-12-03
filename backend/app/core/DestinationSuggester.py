"""Destination suggestions while a traveler types, from Photon (OpenStreetMap data).

Nominatim's usage policy forbids search-as-you-type, so suggestions come from
Photon, which is built for it. Its public instance is free for fair use:
identify the application, keep the volume low and cache answers.
https://photon.komoot.io
"""

import logging
import threading
import time
from collections import OrderedDict
from dataclasses import dataclass
from typing import Protocol

import httpx

from backend.app.core.config import get_settings

logger = logging.getLogger(__name__)

# Countries where a city name alone is often ambiguous, so the state is shown too.
_STATE_COUNTRIES = {"US", "CA", "AU"}
_LAYER_ORDER = {"city": 0}
_CACHE_SIZE = 512
_CACHE_SECONDS = 24 * 3600


@dataclass(frozen=True)
class Suggestion:
    name: str
    country: str | None
    label: str


class DestinationSuggester(Protocol):
    def suggest(self, query: str, limit: int) -> list[Suggestion]:
        """Places whose name starts like `query`. May raise on failure."""
        ...


def suggestion_label(name: str, state: str | None, country: str | None, code: str | None) -> str:
    """ "Paris, France"; "Paris, Texas, United States"; "Japan"."""
    parts = [name]
    if state and state != name and (code or "").upper() in _STATE_COUNTRIES:
        parts.append(state)
    if country and country != name:
        parts.append(country)
    return ", ".join(parts)


class PhotonSuggester:
    _cache: OrderedDict[tuple[str, int], tuple[float, list[Suggestion]]] = OrderedDict()
    _cache_lock = threading.Lock()

    def __init__(
        self,
        base_url: str,
        user_agent: str,
        timeout_seconds: float,
        *,
        transport: httpx.BaseTransport | None = None,
    ):
        self._base_url = base_url.rstrip("/")
        self._user_agent = user_agent
        self._timeout = timeout_seconds
        self._transport = transport

    @classmethod
    def clear_cache(cls) -> None:
        with cls._cache_lock:
            cls._cache.clear()

    def _cached(self, key: tuple[str, int]) -> list[Suggestion] | None:
        with PhotonSuggester._cache_lock:
            hit = PhotonSuggester._cache.get(key)
            if hit is None or hit[0] < time.monotonic():
                return None
            PhotonSuggester._cache.move_to_end(key)
            return hit[1]

    def _store(self, key: tuple[str, int], value: list[Suggestion]) -> None:
        with PhotonSuggester._cache_lock:
            PhotonSuggester._cache[key] = (time.monotonic() + _CACHE_SECONDS, value)
            PhotonSuggester._cache.move_to_end(key)
            while len(PhotonSuggester._cache) > _CACHE_SIZE:
                PhotonSuggester._cache.popitem(last=False)

    def suggest(self, query: str, limit: int) -> list[Suggestion]:
        key = (query.strip().lower(), limit)
        cached = self._cached(key)
        if cached is not None:
            return cached
        with httpx.Client(
            timeout=self._timeout,
            headers={"User-Agent": self._user_agent},
            transport=self._transport,
        ) as client:
            response = client.get(
                f"{self._base_url}/api/",
                params=[
                    ("q", query),
                    # Ask for extra rows: duplicates are dropped and cities move up below.
                    ("limit", str(limit * 3)),
                    ("lang", "en"),
                    ("layer", "city"),
                    ("layer", "state"),
                    ("layer", "country"),
                ],
            )
            response.raise_for_status()
            features = response.json().get("features", [])
        results: list[Suggestion] = []
        seen: set[str] = set()
        # Trip destinations are mostly cities: list them before regions and countries,
        # keeping Photon's relevance order within each group.
        features = sorted(
            features,
            key=lambda f: _LAYER_ORDER.get((f.get("properties") or {}).get("type"), 1),
        )
        for feature in features:
            properties = feature.get("properties") or {}
            name = (properties.get("name") or "").strip()
            if not name:
                continue
            country = properties.get("country")
            label = suggestion_label(
                name, properties.get("state"), country, properties.get("countrycode")
            )
            if label.lower() in seen:
                continue
            seen.add(label.lower())
            results.append(Suggestion(name=name, country=country, label=label))
            if len(results) == limit:
                break
        self._store(key, results)
        return results


def get_destination_suggester() -> DestinationSuggester | None:
    settings = get_settings()
    if not settings.geocoding_enabled:
        return None
    return PhotonSuggester(
        str(settings.photon_url),
        settings.geocoding_user_agent,
        settings.suggestion_timeout_seconds,
    )
