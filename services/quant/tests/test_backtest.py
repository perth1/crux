"""Backtest against portfolios small enough to compute by hand (PLAN.md §12 Phase 6 acceptance)."""

import numpy as np
import pandas as pd
import pytest
from hypothesis import given, settings
from hypothesis import strategies as st

from app.quant.backtest import (
    Policy,
    PolicyResult,
    _trade_to,
    backtest,
    calendar_ends,
    curve_points,
)

QUARTERS = pd.DatetimeIndex(["2026-03-31", "2026-06-30", "2026-09-30", "2026-12-31"])
RETURNS = pd.DataFrame(
    {"a": [0.10, 0.20, -0.10, 0.05], "b": [0.00, -0.10, 0.10, 0.02]}, index=QUARTERS
)
WEIGHTS = {"a": 0.5, "b": 0.3, "cash": 0.2}
RF = 1.01**4 - 1  # cash earns 1% a quarter
CAPITAL = 1_000_000.0


def run(policy: Policy, cost_bps: float) -> PolicyResult:
    [result] = backtest(
        RETURNS,
        WEIGHTS,
        [policy],
        initial_capital=CAPITAL,
        cost_bps=cost_bps,
        rf=RF,
        periods_per_year=4,
    )
    return result


def test_buy_and_hold_by_hand_with_cost() -> None:
    r = run(Policy("none"), cost_bps=10)
    # 10 bps on the 80% bought as assets (cash is free): V0 = 1,000,000 / 1.0008
    v0 = 1_000_000 / 1.0008
    # growth: a 1.1 x 1.2 x 0.9 x 1.05 = 1.2474, b 1.0 x 0.9 x 1.1 x 1.02 = 1.0098, cash 1.01^4
    a, b, cash = 0.5 * v0 * 1.2474, 0.3 * v0 * 1.0098, 0.2 * v0 * 1.04060401
    assert r.final_value == pytest.approx(a + b + cash, rel=1e-12)
    assert r.total_cost == pytest.approx(1_000_000 - v0, rel=1e-12)
    assert r.rebalances == 0 and r.turnover == 0
    total = a + b + cash
    assert r.final_weights == pytest.approx({"a": a / total, "b": b / total, "cash": cash / total})
    # the first period already carries the purchase cost
    assert r.values[0] == CAPITAL
    assert r.values[1] == pytest.approx(v0 * (0.5 * 1.1 + 0.3 * 1.0 + 0.2 * 1.01))


def test_quarterly_rebalance_by_hand_without_cost() -> None:
    r = run(Policy("calendar", frequency="quarterly"), cost_bps=0)
    # back to 50/30/20 after quarters 1-3, so each quarter earns the weighted return
    p = [0.05 + 0.002, 0.10 - 0.03 + 0.002, -0.05 + 0.03 + 0.002, 0.025 + 0.006 + 0.002]
    assert r.final_value == pytest.approx(CAPITAL * np.prod([1 + x for x in p]), rel=1e-12)
    assert r.rebalances == 3
    assert r.total_cost == 0


def test_yearly_rebalance_never_trades_within_one_year() -> None:
    hold = run(Policy("none"), cost_bps=10)
    yearly = run(Policy("calendar", frequency="yearly"), cost_bps=10)
    assert yearly.rebalances == 0
    assert yearly.final_value == pytest.approx(hold.final_value)


def test_threshold() -> None:
    wide = run(Policy("threshold", band=0.5), cost_bps=0)
    tight = run(Policy("threshold", band=0.0001), cost_bps=0)
    quarterly = run(Policy("calendar", frequency="quarterly"), cost_bps=0)
    hold = run(Policy("none"), cost_bps=0)
    assert wide.rebalances == 0
    assert wide.final_value == pytest.approx(hold.final_value)
    assert tight.rebalances == 3
    assert tight.final_value == pytest.approx(quarterly.final_value)


def test_costs_are_paid_out_of_the_portfolio() -> None:
    free = run(Policy("calendar", frequency="quarterly"), cost_bps=0)
    costly = run(Policy("calendar", frequency="quarterly"), cost_bps=50)
    assert costly.final_value < free.final_value
    assert costly.total_cost > 1_000_000 * 0.005 * 0.8  # more than the purchase
    assert costly.turnover > 0


def test_trade_to_pays_cost_on_non_cash_trades() -> None:
    holdings = np.array([600.0, 300.0, 100.0])
    target = np.array([0.5, 0.3, 0.2])
    costly = np.array([True, True, False])
    after, cost = _trade_to(holdings, target, costly, 0.001)
    assert after / after.sum() == pytest.approx(target)
    traded = np.abs(after - holdings)[costly].sum()
    assert cost == pytest.approx(0.001 * traded, rel=1e-9)
    assert after.sum() == pytest.approx(1000 - cost, rel=1e-12)


def test_calendar_ends() -> None:
    weeks = pd.date_range("2026-01-02", periods=10, freq="W-FRI")  # Jan 2 … Mar 6
    ends = calendar_ends(weeks, "monthly")
    assert [d.strftime("%m-%d") for d in weeks[ends]] == ["01-30", "02-27"]
    assert not ends[-1]  # the final period never trades


def test_curve_points() -> None:
    weeks = pd.date_range("2016-12-09", periods=520, freq="W-FRI")
    picks, start = curve_points(weeks)
    assert picks[0] == 0 and picks[-1] == 520 and len(picks) <= 401
    assert start == (weeks[0] - pd.Timedelta(days=7)).date()


@settings(max_examples=40, deadline=None)
@given(
    rets=st.lists(st.floats(-0.2, 0.2), min_size=8, max_size=40),
    w=st.floats(0.1, 0.9),
    policy=st.sampled_from(
        [Policy("none"), Policy("calendar", frequency="monthly"), Policy("threshold", band=0.01)]
    ),
)
def test_identical_assets_never_drift(rets: list[float], w: float, policy: Policy) -> None:
    """Two assets with the same returns stay at their weights: no policy trades, all agree."""
    index = pd.date_range("2026-01-02", periods=len(rets), freq="W-FRI")
    returns = pd.DataFrame({"x": rets, "y": rets}, index=index)
    [r] = backtest(
        returns,
        {"x": w, "y": 1 - w},
        [policy],
        initial_capital=1e6,
        cost_bps=25,
        rf=0.0,
        periods_per_year=52,
    )
    expected = 1e6 / 1.0025 * np.prod([1 + x for x in rets])
    assert r.final_value == pytest.approx(expected, rel=1e-9)
    assert r.rebalances == 0 or r.total_cost == pytest.approx(1e6 - 1e6 / 1.0025, rel=1e-6)
    assert sum(r.final_weights.values()) == pytest.approx(1.0)
