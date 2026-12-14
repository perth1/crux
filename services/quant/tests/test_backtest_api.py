from collections.abc import Iterator
from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.api.deps import get_market_data
from app.core.config import Settings
from app.main import create_app
from tests.test_optimize_api import AAPL, AUTH, GOLD, PTT, FakeMarketData

POLICIES = [
    {"kind": "none"},
    {"kind": "calendar", "frequency": "monthly"},
    {"kind": "calendar", "frequency": "yearly"},
    {"kind": "threshold", "band": 0.05},
]


@pytest.fixture
def api(settings: Settings) -> Iterator[TestClient]:
    app = create_app(settings)
    md = FakeMarketData()
    app.dependency_overrides[get_market_data] = lambda: md
    yield TestClient(app)


def body(**extra: Any) -> dict[str, Any]:
    return {
        "assets": [
            {"asset_id": PTT, "asset_class": "th_equity"},
            {"asset_id": AAPL, "asset_class": "us_equity"},
            {"asset_id": GOLD, "asset_class": "gold"},
            {"asset_id": "cash", "asset_class": "cash"},
        ],
        "weights": {PTT: 0.4, AAPL: 0.3, GOLD: 0.2, "cash": 0.1},
        "initial_capital": 1_000_000,
        "cost_bps": 10,
        "policies": POLICIES,
        **extra,
    }


def test_backtest(api: TestClient) -> None:
    res = api.post("/v1/backtest", json=body(), headers=AUTH)
    assert res.status_code == 200, res.text
    out = res.json()
    assert [p["key"] for p in out["policies"]] == [
        "none",
        "calendar:monthly",
        "calendar:yearly",
        "threshold:0.05",
    ]
    for p in out["policies"]:
        assert len(p["values"]) == len(out["dates"])
        assert p["values"][0] == 1_000_000
        assert p["values"][-1] == pytest.approx(p["final_value"])
        assert p["total_cost"] > 0
        assert sum(p["final_weights"].values()) == pytest.approx(1.0)
    hold, monthly, yearly, _ = out["policies"]
    assert hold["rebalances"] == 0 and hold["turnover"] == 0
    assert monthly["rebalances"] > yearly["rebalances"] > 0
    assert monthly["total_cost"] > yearly["total_cost"]
    assert out["dates"][0] == out["start"]


def test_backtest_daily_and_free(api: TestClient) -> None:
    res = api.post("/v1/backtest", json=body(frequency="daily", cost_bps=0), headers=AUTH)
    assert res.status_code == 200, res.text
    out = res.json()
    assert out["frequency"] == "daily" and len(out["dates"]) <= 401
    assert out["policies"][0]["total_cost"] == 0


@pytest.mark.parametrize(
    "change",
    [
        {"policies": []},
        {"policies": [{"kind": "calendar"}]},
        {"policies": [{"kind": "threshold"}]},
        {"policies": [{"kind": "threshold", "band": 0.9}]},
        {"policies": [{"kind": "none"}, {"kind": "none"}]},
        {"policies": [{"kind": "none"}] * 7},
        {"cost_bps": 500},
        {"initial_capital": 0},
    ],
)
def test_backtest_validation(api: TestClient, change: dict[str, Any]) -> None:
    assert api.post("/v1/backtest", json=body(**change), headers=AUTH).status_code == 422


def test_backtest_needs_the_internal_key(api: TestClient) -> None:
    assert api.post("/v1/backtest", json=body()).status_code in (401, 403)
