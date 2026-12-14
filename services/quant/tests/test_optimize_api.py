from collections.abc import Iterator, Sequence
from datetime import date, timedelta

import numpy as np
import pytest
from fastapi.testclient import TestClient

from app.api.deps import get_market_data
from app.core.config import Settings
from app.main import create_app
from app.quant.repository import AssetMeta
from tests.conftest import TEST_KEY

AUTH = {"X-Internal-Key": TEST_KEY}
PTT = "11111111-1111-4111-8111-111111111111"
AAPL = "22222222-2222-4222-8222-222222222222"
GOLD = "33333333-3333-4333-8333-333333333333"
NEW = "44444444-4444-4444-8444-444444444444"


def history(years: float, seed: int, base: float) -> list[tuple[date, float]]:
    end = date.today()
    days = [end - timedelta(days=d) for d in range(int(365 * years), -1, -1)]
    days = [d for d in days if d.weekday() < 5]
    steps = np.random.default_rng(seed).normal(0.0004, 0.012, len(days))
    return list(zip(days, (base * np.cumprod(1 + steps)).tolist(), strict=True))


class FakeMarketData:
    def __init__(self) -> None:
        self.meta = {
            PTT: AssetMeta(PTT, "PTT", "THB", "th_equity"),
            AAPL: AssetMeta(AAPL, "AAPL", "USD", "us_equity"),
            GOLD: AssetMeta(GOLD, "GOLD", "THB", "gold"),
            NEW: AssetMeta(NEW, "NEW", "USD", "us_equity"),
        }
        self.series = {
            PTT: history(6, 1, 35),
            AAPL: history(6, 2, 150),
            GOLD: history(6, 3, 60000),
            NEW: history(1, 4, 20),
        }

    def assets(self, ids: Sequence[str]) -> list[AssetMeta]:
        return [self.meta[i] for i in ids if i in self.meta]

    def prices(self, ids: Sequence[str], start: date) -> dict[str, list[tuple[date, float]]]:
        return {i: [(d, p) for d, p in self.series.get(i, []) if d >= start] for i in ids}

    def fx(self, start: date) -> list[tuple[date, float]]:
        return [(d, 33.0) for d, _ in history(7, 0, 1)]


@pytest.fixture
def api(settings: Settings) -> Iterator[TestClient]:
    app = create_app(settings)
    md = FakeMarketData()
    app.dependency_overrides[get_market_data] = lambda: md
    yield TestClient(app)


ASSETS = [
    {"asset_id": PTT, "asset_class": "th_equity"},
    {"asset_id": AAPL, "asset_class": "us_equity"},
    {"asset_id": GOLD, "asset_class": "gold"},
    {"asset_id": "cash", "asset_class": "cash"},
]


def test_requires_the_internal_key(api: TestClient) -> None:
    assert api.post("/v1/optimize", json={"assets": ASSETS}).status_code == 401
    assert api.post("/v1/frontier", json={"assets": ASSETS}).status_code == 401


def test_optimize_respects_bounds_and_reports_everything(api: TestClient) -> None:
    res = api.post(
        "/v1/optimize",
        headers=AUTH,
        json={
            "assets": ASSETS,
            "current_weights": {PTT: 0.4, AAPL: 0.3, GOLD: 0.1, "cash": 0.2},
            "objective": "min_volatility",
            "bounds": {"cash": [0, 0.25]},
            "class_bounds": {"gold": [0.1, 0.3]},
        },
    )
    assert res.status_code == 200, res.text
    body = res.json()
    w = body["weights"]
    assert set(w) == {PTT, AAPL, GOLD, "cash"}
    assert sum(w.values()) == pytest.approx(1, abs=1e-6)
    assert w["cash"] <= 0.25 + 1e-6
    assert 0.1 - 1e-6 <= w[GOLD] <= 0.3 + 1e-6
    assert len(body["frontier"]) >= 40
    assert body["current"]["volatility"] > 0
    assert body["assets"]["cash"] == {"exp_return": 0.02, "volatility": 0.0}
    assert body["frequency"] == "weekly" and body["observations"] >= 250
    assert body["excluded"] == {}


def test_short_history_is_excluded_with_a_warning(api: TestClient) -> None:
    res = api.post(
        "/v1/optimize",
        headers=AUTH,
        json={
            "assets": [*ASSETS, {"asset_id": NEW, "asset_class": "us_equity"}],
            "objective": "hrp",
        },
    )
    assert res.status_code == 200, res.text
    body = res.json()
    assert NEW in body["excluded"] and NEW not in body["weights"]
    assert any(m.startswith("NEW: less than 3 years of data") for m in body["warnings"])


def test_frontier_only(api: TestClient) -> None:
    res = api.post(
        "/v1/frontier", headers=AUTH, json={"assets": ASSETS, "current_weights": {PTT: 1}}
    )
    assert res.status_code == 200, res.text
    body = res.json()
    assert "weights" not in body and len(body["frontier"]) >= 40
    assert body["current"]["exp_return"] == pytest.approx(body["assets"][PTT]["exp_return"])


@pytest.mark.parametrize(
    ("payload", "code"),
    [
        ({"assets": [ASSETS[0], ASSETS[0]]}, "VALIDATION_ERROR"),
        ({"assets": ASSETS, "objective": "efficient_risk"}, "VALIDATION_ERROR"),
        ({"assets": ASSETS, "bounds": {AAPL: [0.5, 0.2]}}, "VALIDATION_ERROR"),
        ({"assets": ASSETS, "bounds": {NEW: [0, 0.5]}}, "VALIDATION_ERROR"),
        ({"assets": [{"asset_id": "nope", "asset_class": "gold"}]}, "VALIDATION_ERROR"),
        (
            {
                "assets": [
                    {"asset_id": f"{i:08d}-0000-4000-8000-000000000000", "asset_class": "gold"}
                    for i in range(31)
                ]
            },
            "VALIDATION_ERROR",
        ),
        ({"assets": [{"asset_id": "cash", "asset_class": "cash"}]}, "INSUFFICIENT_DATA"),
        (
            {
                "assets": [
                    {"asset_id": "55555555-5555-4555-8555-555555555555", "asset_class": "gold"}
                ]
            },
            "UNKNOWN_ASSET",
        ),
        ({"assets": [{"asset_id": NEW, "asset_class": "us_equity"}]}, "INSUFFICIENT_DATA"),
        (
            {
                "assets": ASSETS,
                "bounds": {PTT: [0, 0.1], AAPL: [0, 0.1], GOLD: [0, 0.1], "cash": [0, 0.1]},
            },
            "INFEASIBLE_CONSTRAINTS",
        ),
        (
            {"assets": ASSETS, "objective": "hrp", "class_bounds": {"gold": [0, 0.2]}},
            "UNSUPPORTED_CONSTRAINTS",
        ),
    ],
)
def test_bad_requests_are_explained(api: TestClient, payload: dict[str, object], code: str) -> None:
    res = api.post("/v1/optimize", headers=AUTH, json=payload)
    assert res.status_code == 422, res.text
    assert res.json()["error"]["code"] == code
