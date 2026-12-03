import fakeredis
import pytest

from backend.app.core.config import Settings
from backend.app.core.DestinationSuggester import get_destination_suggester
from backend.app.core.Geocoder import get_geocoder
from backend.app.core.refresh_sessions import RefreshSessionStore
from backend.app.main import app


@pytest.fixture
def refresh_store():
    return RefreshSessionStore(
        fakeredis.FakeRedis(decode_responses=True), Settings(_env_file=None)
    )


@pytest.fixture(autouse=True)
def no_real_geocoding():
    """Tests must never call the public Nominatim or Photon services."""
    app.dependency_overrides[get_geocoder] = lambda: None
    app.dependency_overrides[get_destination_suggester] = lambda: None
    yield
    app.dependency_overrides.pop(get_geocoder, None)
    app.dependency_overrides.pop(get_destination_suggester, None)
