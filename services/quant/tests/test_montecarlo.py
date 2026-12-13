"""Monte Carlo: reproducible by seed, exact when nothing is random, fast enough (PLAN.md §6.4)."""

import time
from typing import get_args

import numpy as np
import pandas as pd
import pytest
from hypothesis import given, settings
from hypothesis import strategies as st

from app.quant.montecarlo import Method, histogram, point_steps, simulate, summarise
from app.quant.risk import cash_return

METHODS = get_args(Method)


def history(periods: int = 260, assets: int = 10, seed: int = 1) -> pd.DataFrame:
    rng = np.random.default_rng(seed)
    return pd.DataFrame(
        rng.normal(0.002, 0.03, (periods, assets)), columns=[f"a{i}" for i in range(assets)]
    )


def equal_weights(returns: pd.DataFrame, cash: float = 0.0) -> dict[str, float]:
    w = {c: (1 - cash) / returns.shape[1] for c in returns.columns}
    return {**w, "cash": cash} if cash else w


@pytest.mark.parametrize("method", METHODS)
def test_same_seed_same_result(method: Method) -> None:
    r = history()
    kw = dict(rf=0.02, periods_per_year=52, initial_value=1e6, n_paths=2000, method=method)
    a = simulate(r, equal_weights(r, 0.1), seed=42, monthly_contribution=5000, **kw)  # type: ignore[arg-type]
    b = simulate(r, equal_weights(r, 0.1), seed=42, monthly_contribution=5000, **kw)  # type: ignore[arg-type]
    c = simulate(r, equal_weights(r, 0.1), seed=43, monthly_contribution=5000, **kw)  # type: ignore[arg-type]
    assert np.array_equal(a.final, b.final)
    assert np.array_equal(a.percentiles, b.percentiles)
    assert summarise(a) == summarise(b)
    assert not np.array_equal(a.final, c.final)


def test_unseeded_run_reports_a_seed_that_replays_it() -> None:
    r = history(assets=3)
    first = simulate(
        r, equal_weights(r), rf=0.02, periods_per_year=52, initial_value=1e5, n_paths=1000
    )
    again = simulate(
        r,
        equal_weights(r),
        rf=0.02,
        periods_per_year=52,
        initial_value=1e5,
        n_paths=1000,
        seed=first.seed,
    )
    assert np.array_equal(first.final, again.final)


@settings(max_examples=60, deadline=None)
@given(
    rets=st.lists(st.floats(-0.05, 0.05), min_size=1, max_size=4),
    cash=st.floats(0, 0.9),
    rf=st.floats(0, 0.1),
    initial=st.floats(1e3, 1e8),
    contribution=st.sampled_from([0.0, 1_000.0, 25_000.0]),
    years=st.integers(1, 3),
    method=st.sampled_from(METHODS),
)
def test_no_volatility_is_deterministic(
    rets: list[float],
    cash: float,
    rf: float,
    initial: float,
    contribution: float,
    years: int,
    method: Method,
) -> None:
    """Every period returns the same thing: every path, and every percentile, is the same number,
    and equals compounding by hand."""
    returns = pd.DataFrame(
        np.tile(rets, (60, 1)), columns=[f"a{i}" for i in range(len(rets))], dtype=float
    )
    weights = equal_weights(returns, cash)
    sim = simulate(
        returns,
        weights,
        rf=rf,
        periods_per_year=52,
        initial_value=initial,
        monthly_contribution=contribution,
        horizon_years=years,
        n_paths=1000,
        method=method,
        seed=0,
    )

    per_period = sum(weights[c] * r for c, r in zip(returns.columns, rets, strict=True))
    per_period += cash * cash_return(rf, 52)
    expected = initial
    for step in range(1, years * 52 + 1):
        expected *= 1 + per_period
        expected += contribution * ((step * 12) // 52 - ((step - 1) * 12) // 52)

    assert np.allclose(sim.final, expected, rtol=1e-9)
    assert np.allclose(sim.percentiles, sim.percentiles[:, [0]], rtol=1e-9)
    s = summarise(sim)
    assert s.p5 == pytest.approx(s.p95, rel=1e-9)
    assert s.prob_loss in (0.0, 1.0)
    edges, counts = histogram(sim.final)
    assert counts == [1000] and len(edges) == 2


def test_contributions_are_monthly() -> None:
    r = history(assets=2)
    sim = simulate(
        r,
        equal_weights(r),
        rf=0.0,
        periods_per_year=52,
        initial_value=100_000,
        monthly_contribution=1_000,
        horizon_years=2,
        n_paths=1000,
        seed=1,
    )
    assert sim.invested[0] == 100_000
    assert sim.invested_total == 100_000 + 24 * 1_000


def test_bootstrap_only_replays_history() -> None:
    r = history(assets=3)
    weights = equal_weights(r)
    port = r.to_numpy() @ np.array(list(weights.values()))
    sim = simulate(
        r,
        weights,
        rf=0.0,
        periods_per_year=52,
        initial_value=1.0,
        n_paths=5000,
        method="bootstrap",
        seed=5,
    )
    assert sim.final.min() >= (1 + port.min()) ** 52 - 1e-12
    assert sim.final.max() <= (1 + port.max()) ** 52 + 1e-12


def test_gbm_matches_historical_volatility() -> None:
    r = history(periods=520, assets=1, seed=9)
    sigma = np.log1p(r["a0"]).std(ddof=1) * np.sqrt(52)
    sim = simulate(
        r, {"a0": 1.0}, rf=0.0, periods_per_year=52, initial_value=1.0, n_paths=10_000, seed=2
    )
    assert np.log(sim.final).std() == pytest.approx(sigma, rel=0.05)


def test_summary_and_histogram_are_consistent() -> None:
    r = history()
    sim = simulate(
        r, equal_weights(r), rf=0.02, periods_per_year=52, initial_value=1e6, n_paths=5000, seed=11
    )
    s = summarise(sim)
    assert s.cvar >= s.var >= 0
    assert 0 <= s.prob_loss <= 1
    assert s.p5 <= s.median <= s.p95
    edges, counts = histogram(sim.final)
    assert len(edges) == len(counts) + 1 == 41
    assert sum(counts) == 5000
    # percentile bands are ordered at every point
    assert np.all(np.diff(sim.percentiles, axis=1) >= 0)


def test_point_steps() -> None:
    assert point_steps(52) == list(range(53))
    pts = point_steps(20 * 52)
    assert pts[0] == 0 and pts[-1] == 1040 and len(pts) <= 261


@pytest.mark.parametrize("method", METHODS)
def test_ten_thousand_paths_under_two_seconds(method: Method) -> None:
    """Acceptance (PLAN.md §12 Phase 5): 10,000 paths x 52 weeks x 10 assets < 2 s."""
    r = history()
    simulate(
        r,
        equal_weights(r),
        rf=0.02,
        periods_per_year=52,
        initial_value=1e6,
        n_paths=1000,
        method=method,
        seed=0,
    )  # warm up
    start = time.perf_counter()
    sim = simulate(
        r,
        equal_weights(r, 0.1),
        rf=0.02,
        periods_per_year=52,
        initial_value=1e6,
        n_paths=10_000,
        method=method,
        seed=0,
    )
    summarise(sim)
    histogram(sim.final)
    assert time.perf_counter() - start < 2.0
