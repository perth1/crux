"""Risk metrics against a portfolio small enough to compute by hand (4 periods, 4 a year)."""

import math

import numpy as np
import pandas as pd
import pytest

from app.quant.risk import cash_return, historical_var, max_drawdown, risk_metrics

DATES = pd.DatetimeIndex(["2026-03-31", "2026-06-30", "2026-09-30", "2026-12-31"])
RETURNS = pd.DataFrame(
    {"a": [0.10, -0.05, 0.02, 0.03], "b": [0.00, 0.01, -0.02, 0.04]}, index=DATES
)
HALF = {"a": 0.5, "b": 0.5}
# Portfolio per period: 0.05, -0.02, 0.00, 0.035


def test_hand_computed_metrics() -> None:
    r = risk_metrics(RETURNS, HALF, rf=0.0, periods_per_year=4)
    # 1.05 x 0.98 x 1.00 x 1.035 = 1.065015 over exactly one year
    assert r.annual_return == pytest.approx(0.065015)
    # sample std of the 4 returns (ddof 1) = sqrt(0.00306875 / 3), x sqrt(4)
    assert r.volatility == pytest.approx(math.sqrt(0.00306875 / 3) * 2)
    assert r.sharpe == pytest.approx(0.065015 / (math.sqrt(0.00306875 / 3) * 2))
    # downside deviation vs 0: sqrt(0.02² / 4) x 2 = 0.02
    assert r.sortino == pytest.approx(0.065015 / 0.02)
    assert r.best_period == pytest.approx(0.05)
    assert r.worst_period == pytest.approx(-0.02)
    # 5th percentile of [-0.02, 0, 0.035, 0.05] (linear): -0.02 + 0.15 x 0.02 = -0.017
    assert r.var == pytest.approx(0.017)
    assert r.cvar == pytest.approx(0.02)


def test_drawdown_dates() -> None:
    rp = RETURNS @ pd.Series(HALF)
    dd = max_drawdown(rp)
    # growth 1.05 → 1.029 → 1.029 → 1.065015: down 2% from the first quarter's peak
    assert dd.depth == pytest.approx(1.029 / 1.05 - 1)
    assert (dd.peak, dd.trough, dd.recovery) == (DATES[0].date(), DATES[1].date(), DATES[3].date())


def test_drawdown_not_recovered_and_from_the_start() -> None:
    rp = pd.Series([-0.1, 0.05, 0.02], index=DATES[:3])
    dd = max_drawdown(rp)
    assert dd.depth == pytest.approx(-0.1)
    assert dd.trough == DATES[0].date()
    assert dd.peak < DATES[0].date()  # the starting value, one period before the first return
    assert dd.recovery is None


def test_no_drawdown() -> None:
    dd = max_drawdown(pd.Series([0.01, 0.02, 0.03], index=DATES[:3]))
    assert dd.depth == 0.0


def test_risk_contributions_add_up() -> None:
    rng = np.random.default_rng(3)
    returns = pd.DataFrame(rng.normal(0.002, 0.03, (200, 4)), columns=list("wxyz"))
    weights = {"w": 0.4, "x": 0.3, "y": 0.2, "z": 0.0, "cash": 0.1}
    r = risk_metrics(returns, weights, rf=0.02, periods_per_year=52)
    assert sum(a.contribution for a in r.assets.values()) == pytest.approx(r.volatility)
    assert sum(a.share for a in r.assets.values()) == pytest.approx(1.0)
    assert r.assets["cash"].contribution == pytest.approx(0.0)
    assert r.assets["z"].weight == 0.0  # held at 0%: still listed, no contribution
    assert r.assets["z"].contribution == pytest.approx(0.0)
    assert r.correlation_ids == list("wxyz")  # cash has no correlation
    m = np.array(r.correlation, dtype=float)
    assert np.allclose(m, m.T) and np.allclose(np.diag(m), 1.0)
    assert np.allclose(m, np.corrcoef(returns.to_numpy(), rowvar=False), atol=1e-6)


def test_cash_earns_the_risk_free_rate_without_risk() -> None:
    rf = 1.02**4 - 1  # 2% a quarter
    assert cash_return(rf, 4) == pytest.approx(0.02)
    alone = risk_metrics(RETURNS[["a"]], {"a": 1.0}, rf=rf, periods_per_year=4)
    mixed = risk_metrics(RETURNS[["a"]], {"a": 0.5, "cash": 0.5}, rf=rf, periods_per_year=4)
    assert mixed.volatility == pytest.approx(alone.volatility / 2)
    assert mixed.assets["cash"].annual_return == pytest.approx(rf)
    assert mixed.assets["cash"].volatility == pytest.approx(0.0)


def test_constant_asset_has_no_correlation() -> None:
    returns = RETURNS.assign(c=0.01)
    r = risk_metrics(returns, {"a": 0.5, "c": 0.5}, rf=0.0, periods_per_year=4)
    ids = r.correlation_ids
    assert r.correlation[ids.index("c")][ids.index("a")] is None


def test_historical_var_is_a_positive_loss() -> None:
    var, cvar = historical_var(np.linspace(-0.1, 0.1, 101))
    assert var == pytest.approx(0.09)
    assert cvar >= var
    assert historical_var(np.array([0.01, 0.02, 0.03])) == (0.0, 0.0)  # never a loss
