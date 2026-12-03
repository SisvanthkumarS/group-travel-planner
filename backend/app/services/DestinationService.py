import logging
from typing import Literal

from sqlalchemy.orm import Session

from backend.app.core.DestinationSuggester import DestinationSuggester, suggestion_label
from backend.app.repositories.AttractionRepository import AttractionRepository
from backend.app.schemas.destination import DestinationSuggestionResponse

logger = logging.getLogger(__name__)


class DestinationService:
    def __init__(self, session: Session, suggester: DestinationSuggester | None = None):
        self.attractions = AttractionRepository(session)
        self.suggester = suggester

    def suggest(self, query: str, limit: int) -> list[DestinationSuggestionResponse]:
        """Cities with saved attractions first, then map search results.

        Map search is best effort: when it is off, slow or failing, the saved cities
        alone are returned, so typing never shows an error.
        """
        text = query.strip()
        results: list[DestinationSuggestionResponse] = []
        seen: set[str] = set()

        def add(
            label: str, name: str, country: str | None, source: Literal["map", "attractions"]
        ) -> None:
            if label.lower() in seen or len(results) >= limit:
                return
            seen.add(label.lower())
            results.append(
                DestinationSuggestionResponse(
                    label=label, name=name, country=country, source=source
                )
            )

        for city, country in self.attractions.cities(text, limit):
            add(suggestion_label(city, None, country, None), city, country, "attractions")
        if self.suggester is not None and len(results) < limit:
            try:
                found = self.suggester.suggest(text, limit)
            except Exception as exc:
                # Log only the failure type; the query is user-entered text.
                logger.warning("Destination suggestions failed (%s).", type(exc).__name__)
                found = []
            for item in found:
                add(item.label, item.name, item.country, "map")
        return results
