from collections.abc import Iterator
from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.api.deps import get_market_data
from app.core.config import Settings
from app.main import create_app
from tests.test_optimize_api import AAPL, AUTH, GOLD, NEW, PTT, FakeMarketData


@pytest.fixture
def api(settings: Settings) -> Iterator[TestClient]:
    app = create_app(settings)
    md = FakeMarketData()
    app.dependency_overrides[get_market_data] = lambda: md
    yield TestClient(app)


def portfolio(**extra: Any) -> dict[str, Any]:
    return {
        "assets": [
            {"asset_id": PTT, "asset_class": "th_equity"},
            {"asset_id": AAPL, "asset_class": "us_equity"},
            {"asset_id": GOLD, "asset_class": "gold"},
            {"asset_id": "cash", "asset_class": "cash"},
        ],
        "weights": {PTT: 0.4, AAPL: 0.3, GOLD: 0.2, "cash": 0.1},
        **extra,
    }


def test_risk(api: TestClient) -> None:
    res = api.post("/v1/risk", json=portfolio(), headers=AUTH)
    assert res.status_code == 200, res.text
    body = res.json()
    m = body["metrics"]
    assert m["volatility"] > 0 and m["var95"] > 0 and m["cvar95"] >= m["var95"]
    assert m["max_drawdown"]["depth"] <= 0
    assert sum(a["share"] for a in body["assets"].values()) == pytest.approx(1.0)
    assert sum(a["contribution"] for a in body["assets"].values()) == pytest.approx(m["volatility"])
    assert body["correlation"]["ids"] == [PTT, AAPL, GOLD]
    assert len(body["correlation"]["matrix"]) == 3
    assert body["frequency"] == "weekly" and body["observations"] >= 250
    assert sum(body["weights"].values()) == pytest.approx(1.0)


def test_risk_reweights_without_short_history(api: TestClient) -> None:
    body = portfolio()
    body["assets"].append({"asset_id": NEW, "asset_class": "us_equity"})
    body["weights"] = {PTT: 0.4, AAPL: 0.3, NEW: 0.3}
    res = api.post("/v1/risk", json=body, headers=AUTH)
    assert res.status_code == 200, res.text
    out = res.json()
    assert NEW in out["excluded"]
    assert out["weights"] == {PTT: pytest.approx(4 / 7), AAPL: pytest.approx(3 / 7)}
    assert any("rescaled to 100%" in w for w in out["warnings"])


def test_risk_daily(api: TestClient) -> None:
    res = api.post("/v1/risk", json=portfolio(frequency="daily"), headers=AUTH)
    assert res.status_code == 200, res.text
    assert res.json()["frequency"] == "daily"


def test_montecarlo_is_reproducible(api: TestClient) -> None:
    body = portfolio(initial_value=1_000_000, monthly_contribution=10_000, n_paths=2000, seed=7)
    a = api.post("/v1/montecarlo", json=body, headers=AUTH)
    b = api.post("/v1/montecarlo", json=body, headers=AUTH)
    assert a.status_code == 200, a.text
    assert a.json() == b.json()
    out = a.json()
    assert out["seed"] == 7 and out["frequency"] == "weekly" and out["periods_per_year"] == 52
    assert len(out["fan"]) == 53
    assert out["fan"][0]["p5"] == out["fan"][0]["p95"] == 1_000_000
    assert out["stats"]["invested"] == 1_000_000 + 12 * 10_000
    assert sum(out["histogram"]["counts"]) == 2000
    assert 0 <= out["stats"]["prob_loss"] <= 1


def test_montecarlo_reports_its_seed(api: TestClient) -> None:
    body = portfolio(initial_value=500_000, n_paths=1000, method="bootstrap")
    first = api.post("/v1/montecarlo", json=body, headers=AUTH).json()
    replay = api.post("/v1/montecarlo", json={**body, "seed": first["seed"]}, headers=AUTH).json()
    assert replay["stats"] == first["stats"]


@pytest.mark.parametrize(
    "change",
    [
        {"weights": {"nope": 1.0}},
        {"weights": {PTT: 0.0}},
        {"n_paths": 50_000},
        {"horizon_years": 40},
        {"initial_value": 0},
        {"seed": -1},
        {"method": "magic"},
    ],
)
def test_montecarlo_validation(api: TestClient, change: dict[str, Any]) -> None:
    body = {**portfolio(initial_value=1e6), **change}
    assert api.post("/v1/montecarlo", json=body, headers=AUTH).status_code == 422


def test_only_cash_is_insufficient(api: TestClient) -> None:
    body = {"assets": [{"asset_id": "cash", "asset_class": "cash"}], "weights": {"cash": 1.0}}
    res = api.post("/v1/risk", json=body, headers=AUTH)
    assert res.status_code == 422
    assert res.json()["error"]["code"] == "INSUFFICIENT_DATA"


def test_needs_the_internal_key(api: TestClient) -> None:
    assert api.post("/v1/risk", json=portfolio()).status_code in (401, 403)
    assert api.post("/v1/montecarlo", json=portfolio(initial_value=1)).status_code in (401, 403)


def test_risk_includes_a_garch_forecast(api: TestClient) -> None:
    body = api.post("/v1/risk", json=portfolio(), headers=AUTH).json()
    g = body["garch"]
    assert body["frequency"] == "weekly"  # GARCH still runs on daily returns
    assert body["garch_note"] is None
    assert g["alpha"] >= 0 and g["beta"] >= 0 and g["persistence"] < 1
    assert [h["days"] for h in g["horizons"]] == [1, 5, 21, 63, 126, 252]
    assert len(g["path"]) == 252 and g["path"][0] == pytest.approx(g["current_vol"], rel=1e-4)
    assert 0 < len(g["history"]) <= 252


def test_risk_reports_why_garch_is_missing(
    api: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    def fail(_: object) -> None:
        raise ValueError("GARCH fit did not converge")

    monkeypatch.setattr("app.api.risk.fit_garch", fail)
    body = api.post("/v1/risk", json=portfolio(), headers=AUTH).json()
    assert body["garch"] is None
    assert body["garch_note"] == "GARCH forecast unavailable: GARCH fit did not converge"
    assert body["metrics"]["volatility"] > 0  # the rest of the report is unaffected
