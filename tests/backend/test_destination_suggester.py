import httpx
import pytest

from backend.app.core.DestinationSuggester import (
    PhotonSuggester,
    Suggestion,
    suggestion_label,
)


def feature(name, state=None, country=None, code=None, kind="city"):
    return {
        "properties": {
            "name": name,
            "state": state,
            "country": country,
            "countrycode": code,
            "type": kind,
        }
    }


def suggester(handler, requests=None):
    def respond(request):
        if requests is not None:
            requests.append(request)
        return handler(request)

    return PhotonSuggester(
        "https://photon.example/",
        "TestAgent/1.0",
        3,
        transport=httpx.MockTransport(respond),
    )


@pytest.fixture(autouse=True)
def empty_cache():
    PhotonSuggester.clear_cache()
    yield
    PhotonSuggester.clear_cache()


def test_labels():
    assert suggestion_label("Paris", "Île-de-France", "France", "FR") == "Paris, France"
    assert (
        suggestion_label("Paris", "Texas", "United States", "US")
        == "Paris, Texas, United States"
    )
    assert suggestion_label("New York", "New York", "United States", "US") == (
        "New York, United States"
    )
    assert suggestion_label("Japan", None, "Japan", "JP") == "Japan"


def test_request_parsing_dedup_and_cache():
    requests = []
    body = {
        "features": [
            feature("New York", "New York", "United States", "US"),
            feature("New York", "New York", "United States", "US"),
            feature("New Delhi", "Delhi", "India", "IN"),
            feature(""),
            feature("Newcastle upon Tyne", "England", "United Kingdom", "GB"),
        ]
    }
    photon = suggester(lambda r: httpx.Response(200, json=body), requests)
    found = photon.suggest("New", 2)
    assert found == [
        Suggestion("New York", "United States", "New York, United States"),
        Suggestion("New Delhi", "India", "New Delhi, India"),
    ]
    request = requests[0]
    assert request.url.host == "photon.example"
    assert request.url.path == "/api/"
    assert request.url.params["q"] == "New"
    assert request.url.params.get_list("layer") == ["city", "state", "country"]
    assert request.headers["User-Agent"] == "TestAgent/1.0"

    assert photon.suggest(" new ", 2) == found
    assert len(requests) == 1


def test_failures_raise_for_the_caller_to_handle():
    photon = suggester(lambda r: httpx.Response(503))
    with pytest.raises(httpx.HTTPStatusError):
        photon.suggest("Par", 5)


def test_cities_come_before_regions_and_countries():
    body = {
        "features": [
            feature("New Zealand", None, "New Zealand", "NZ", kind="country"),
            feature("New Jersey", "New Jersey", "United States", "US", kind="state"),
            feature("New York", "New York", "United States", "US"),
            feature("New Orleans", "Louisiana", "United States", "US"),
        ]
    }
    photon = suggester(lambda r: httpx.Response(200, json=body))
    assert [s.label for s in photon.suggest("New", 4)] == [
        "New York, United States",
        "New Orleans, Louisiana, United States",
        "New Zealand",
        "New Jersey, United States",
    ]
