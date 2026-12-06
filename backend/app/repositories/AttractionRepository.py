import re
from collections.abc import Sequence

from sqlalchemy import and_, case, func, literal, or_, select, tuple_
from sqlalchemy.orm import Session

from backend.app.models.attraction import Attraction


def _escape_like(text: str) -> str:
    return text.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


def compact(text: str) -> str:
    """Letters and digits only, lower case: "9/11 Memorial" -> "911memorial"."""
    return re.sub(r"[^0-9a-z]", "", text.lower())


_LEADING_THE = r"^\s*the\s+"
# Shortest name that may match inside a longer one, so "Park" never does.
MIN_CONTAINED_KEY = 6


def place_key(text: str) -> str:
    """compact() without a leading "The": "The Met Cloisters" -> "metcloisters"."""
    return compact(re.sub(_LEADING_THE, "", text.lower()))


def natural_key(name: str, city: str | None) -> tuple[str, str]:
    """Mirror uq_attractions_name_city: case-insensitive name within a city."""
    return name.strip().lower(), (city or "").strip().lower()


_KEY = tuple_(
    func.lower(func.trim(Attraction.name)),
    func.lower(func.trim(func.coalesce(Attraction.city, ""))),
)


class AttractionRepository:
    def __init__(self, session: Session):
        self.session = session

    def get(self, attraction_id: int) -> Attraction | None:
        return self.session.get(Attraction, attraction_id)

    def by_keys(self, keys: Sequence[tuple[str, str]], *, lock: bool = False) -> list[Attraction]:
        if not keys:
            return []
        query = select(Attraction).where(_KEY.in_(list(keys)))
        if lock:
            query = query.with_for_update()
        return list(self.session.scalars(query))

    def search(
        self,
        *,
        bounds: tuple[float, float, float, float] | None = None,
        category: str | None = None,
        city: str | None = None,
        q: str | None = None,
        limit: int | None = None,
    ) -> list[Attraction]:
        query = select(Attraction).where(Attraction.is_active.is_(True))
        if bounds is not None:
            min_lat, max_lat, min_lng, max_lng = bounds
            query = query.where(Attraction.latitude.between(min_lat, max_lat))
            if min_lng <= max_lng:
                query = query.where(Attraction.longitude.between(min_lng, max_lng))
            else:
                # The viewport crosses the antimeridian.
                query = query.where(
                    or_(Attraction.longitude >= min_lng, Attraction.longitude <= max_lng)
                )
        if category:
            query = query.where(func.lower(Attraction.category) == category.strip().lower())
        if city:
            query = query.where(func.lower(Attraction.city) == city.strip().lower())
        order = [Attraction.name, Attraction.attraction_id]
        if q:
            text = q.strip()
            pattern = f"%{_escape_like(text)}%"
            matches = [
                Attraction.name.ilike(pattern, escape="\\"),
                Attraction.city.ilike(pattern, escape="\\"),
                Attraction.address.ilike(pattern, escape="\\"),
            ]
            # Ignore punctuation and spaces, so "911" finds "9/11 Memorial".
            letters = compact(text)
            if letters:
                matches.append(
                    func.regexp_replace(func.lower(Attraction.name), "[^0-9a-z]", "", "g").like(
                        f"%{letters}%"
                    )
                )
            query = query.where(or_(*matches))
            # Names that start with the text come first, for type-ahead lists.
            starts = Attraction.name.ilike(f"{_escape_like(text)}%", escape="\\")
            order.insert(0, case((starts, 0), else_=1))
        query = query.order_by(*order)
        if limit is not None:
            query = query.limit(limit)
        return list(self.session.scalars(query))

    def place_candidates(self, keys: Sequence[str]) -> list[Attraction]:
        """Active attractions whose place_key() equals one of `keys`, appears inside
        one, or contains one: "Guggenheim Museum" finds "Solomon R. Guggenheim Museum".
        The caller decides which candidate, if any, is really the same place."""
        keys = sorted({key for key in keys if key})
        if not keys:
            return []
        name_key = func.regexp_replace(
            func.regexp_replace(func.lower(Attraction.name), _LEADING_THE, ""),
            "[^0-9a-z]",
            "",
            "g",
        )
        # Keys hold only letters and digits, so they are safe inside LIKE patterns.
        conditions = [name_key.in_(keys)]
        for key in keys:
            conditions.append(
                and_(
                    func.length(name_key) >= MIN_CONTAINED_KEY,
                    literal(key).contains(name_key),
                )
            )
            if len(key) >= MIN_CONTAINED_KEY:
                conditions.append(name_key.contains(key))
        query = (
            select(Attraction)
            .where(Attraction.is_active.is_(True), or_(*conditions))
            .order_by(Attraction.attraction_id)
        )
        return list(self.session.scalars(query))

    def cities(self, prefix: str, limit: int) -> list[tuple[str, str | None]]:
        """Distinct (city, country) of active attractions whose city starts with `prefix`."""
        pattern = f"{_escape_like(prefix.strip())}%"
        query = (
            select(Attraction.city, Attraction.country)
            .where(
                Attraction.is_active.is_(True),
                Attraction.city.is_not(None),
                Attraction.city.ilike(pattern, escape="\\"),
            )
            .group_by(Attraction.city, Attraction.country)
            .order_by(func.count().desc(), Attraction.city)
            .limit(limit)
        )
        return [(city, country) for city, country in self.session.execute(query)]

    def add(self, attraction: Attraction) -> Attraction:
        self.session.add(attraction)
        self.session.flush()
        self.session.refresh(attraction)
        return attraction
