from collections.abc import Iterator
from datetime import date

import pytest
from fastapi.testclient import TestClient
from pydantic import SecretStr

from app.api.deps import get_ingest_service, get_provider
from app.core.config import Settings
from app.data.models import Quote
from app.ingest.service import IngestService
from app.main import create_app
from tests.conftest import TEST_KEY
from tests.fakes import FakeProvider, MemoryRepository, asset, bars

AUTH = {"X-Internal-Key": TEST_KEY}

QUOTES = [
    Quote("NVDA", "NVIDIA Corporation", "NMS", "EQUITY"),
    Quote("NVDA.TO", "NVIDIA CDR", "TOR", "EQUITY"),
    Quote("NVDX", "T-Rex 2X Long NVIDIA", "BTS", "ETF"),
]


@pytest.fixture
def repo() -> MemoryRepository:
    return MemoryRepository([asset("PTT.BK", "th_equity", "THB")])


@pytest.fixture
def provider() -> FakeProvider:
    return FakeProvider(
        {
            "PTT.BK": bars(("2026-12-11", "37.80")),
            "NVDA": bars(("2026-12-11", "182.25")),
        },
        quotes=QUOTES,
    )


@pytest.fixture
def api(settings: Settings, repo: MemoryRepository, provider: FakeProvider) -> Iterator[TestClient]:
    app = create_app(settings)
    app.dependency_overrides[get_provider] = lambda: provider
    app.dependency_overrides[get_ingest_service] = lambda: IngestService(
        provider, repo, today=lambda: date(2026, 12, 12)
    )
    yield TestClient(app)


@pytest.mark.parametrize(
    ("method", "path"),
    [
        ("post", "/ingest/daily"),
        ("post", "/ingest/backfill-all"),
        ("post", "/ingest/rebase-adjusted"),
        ("post", "/ingest/backfill"),
        ("post", "/v1/assets/search"),
    ],
)
def test_endpoints_require_the_key(api: TestClient, method: str, path: str) -> None:
    res = api.request(method, path, json={})
    assert res.status_code == 401


def test_ingest_without_database_is_503(client: TestClient) -> None:
    res = client.post("/ingest/daily", headers=AUTH)
    assert res.status_code == 503
    assert res.json()["error"]["code"] == "INGEST_NOT_CONFIGURED"


def test_unreachable_database_is_503(settings: Settings) -> None:
    broken = settings.model_copy(
        update={"database_url": SecretStr("postgresql://nobody:wrong@127.0.0.1:1/postgres")}
    )
    res = TestClient(create_app(broken)).post("/ingest/daily", headers=AUTH)
    assert res.status_code == 503
    body = res.json()
    assert body["error"]["code"] == "DATABASE_UNAVAILABLE"
    assert "wrong" not in res.text


def test_search_keeps_only_supported_assets(api: TestClient) -> None:
    res = api.post("/v1/assets/search", headers=AUTH, json={"q": "nvd"})
    assert res.status_code == 200
    symbols = [r["provider_symbol"] for r in res.json()["results"]]
    assert symbols == ["NVDA", "NVDX"]
    assert res.json()["results"][0]["asset_class"] == "us_equity"


def test_search_validates_input(api: TestClient) -> None:
    res = api.post("/v1/assets/search", headers=AUTH, json={"q": ""})
    assert res.status_code == 422
    assert res.json()["error"]["code"] == "VALIDATION_ERROR"


def test_search_provider_failure_is_502(settings: Settings) -> None:
    app = create_app(settings)
    app.dependency_overrides[get_provider] = lambda: FakeProvider(fail=True)
    res = TestClient(app).post("/v1/assets/search", headers=AUTH, json={"q": "x"})
    assert res.status_code == 502
    assert res.json()["error"]["code"] == "PROVIDER_ERROR"


def test_daily_report(api: TestClient, repo: MemoryRepository) -> None:
    res = api.post("/ingest/daily", headers=AUTH)
    assert res.status_code == 200
    body = res.json()
    assert body["assets"] == 1 and body["prices"] == 1 and body["snapshots"] == 7


def test_backfill_all_reports_remaining(api: TestClient) -> None:
    res = api.post("/ingest/backfill-all?limit=5", headers=AUTH)
    assert res.status_code == 200
    assert res.json()["remaining"] == 0


def test_backfill_adds_a_new_symbol(api: TestClient, repo: MemoryRepository) -> None:
    res = api.post("/ingest/backfill", headers=AUTH, json={"symbol": "nvda"})
    assert res.status_code == 200
    body = res.json()
    assert body["asset"]["provider_symbol"] == "NVDA"
    assert body["asset"]["backfilled_from"] == "2026-12-11"
    assert "NVDA" in repo.assets


def test_backfill_unsupported_is_422(api: TestClient) -> None:
    res = api.post("/ingest/backfill", headers=AUTH, json={"symbol": "NVDA.TO"})
    assert res.status_code == 422
    assert res.json()["error"]["code"] == "UNSUPPORTED_ASSET"


def test_backfill_unknown_is_404(api: TestClient) -> None:
    res = api.post("/ingest/backfill", headers=AUTH, json={"symbol": "ZZZZ"})
    assert res.status_code == 404


def test_backfill_rejects_odd_symbols(api: TestClient) -> None:
    res = api.post("/ingest/backfill", headers=AUTH, json={"symbol": "PTT; drop table"})
    assert res.status_code == 422


def test_rebase_adjusted_reports_remaining(api: TestClient) -> None:
    res = api.post("/ingest/rebase-adjusted?limit=1&offset=0", headers=AUTH)
    assert res.status_code == 200
    body = res.json()
    assert body["assets"] == 1 and "rebased" in body and body["remaining"] >= 0
    assert api.post("/ingest/rebase-adjusted?limit=0", headers=AUTH).status_code == 422
