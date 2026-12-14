"""Phase 4 acceptance (PLAN.md §12): constraints are always respected, < 1 s for 10 assets."""

import time

import numpy as np
import pandas as pd
import pytest
from hypothesis import HealthCheck, given, settings
from hypothesis import strategies as st
from scipy.optimize import linprog

from app.quant.optimizer import (
    CASH_ID,
    Constraints,
    OptimizeError,
    build_model,
    hrp_weights,
    optimize,
    solve,
)
from app.quant.optimizer import TOL as OPT_TOL

CLASSES = ["th_equity", "us_equity", "bond", "gold", "crypto"]
TOL = 1e-5


def make_returns(n: int, seed: int, periods: int = 156) -> pd.DataFrame:
    rng = np.random.default_rng(seed)
    market = rng.normal(0.002, 0.02, (periods, 1))
    loadings = rng.uniform(0.2, 1.2, n)
    drift = rng.uniform(-0.001, 0.004, n)
    noise = rng.normal(0, rng.uniform(0.01, 0.05, n), (periods, n))
    data = market * loadings + noise + drift
    index = pd.date_range("2023-01-06", periods=periods, freq="W-FRI")
    return pd.DataFrame(data, columns=[f"a{i}" for i in range(n)], index=index)


def lp_feasible(ids: list[str], c: Constraints) -> bool:
    """Independent oracle: does any long-only w with sum 1 meet every bound?

    Within the optimizer's own tolerance (OPT_TOL), which accepts e.g. an asset floor of 1e-6 inside
    a class capped at 0.
    """
    n = len(ids)
    bounds = [(max(lo - OPT_TOL, 0.0), hi + OPT_TOL) for lo, hi in map(c.bounds_of, ids)]
    a_ub, b_ub = [], []
    for cls, (lo, hi) in c.class_bounds.items():
        mask = [1.0 if c.asset_class.get(i) == cls else 0.0 for i in ids]
        a_ub += [mask, [-m for m in mask]]
        b_ub += [hi + OPT_TOL, -max(lo - OPT_TOL, 0.0)]
    res = linprog(
        np.zeros(n),
        A_ub=a_ub or None,
        b_ub=b_ub or None,
        A_eq=[np.ones(n)],
        b_eq=[1.0],
        bounds=bounds,
        method="highs",
    )
    if res.status != 0:
        return False
    # HiGHS may call a problem that misses by ~1e-5 feasible: check its answer.
    x = np.asarray(res.x)
    slack = 1e-9
    ok = abs(x.sum() - 1) <= slack and all(
        lo - slack <= v <= hi + slack for v, (lo, hi) in zip(x, bounds, strict=True)
    )
    return ok and all(
        float(np.dot(row, x)) <= limit + slack for row, limit in zip(a_ub, b_ub, strict=True)
    )


def assert_respects(weights: dict[str, float], c: Constraints) -> None:
    w = np.array(list(weights.values()))
    assert abs(w.sum() - 1) < TOL, f"sum {w.sum()}"
    for i, x in weights.items():
        lo, hi = c.bounds_of(i)
        assert lo - TOL <= x <= hi + TOL, f"{i}: {x} outside [{lo}, {hi}]"
    for cls, (lo, hi) in c.class_bounds.items():
        total = sum(x for i, x in weights.items() if c.asset_class.get(i) == cls)
        assert lo - TOL <= total <= hi + TOL, f"class {cls}: {total} outside [{lo}, {hi}]"


@st.composite
def problems(draw: st.DrawFn) -> tuple[pd.DataFrame, Constraints, bool, str, float | None]:
    n = draw(st.integers(2, 10))
    seed = draw(st.integers(0, 10_000))
    include_cash = draw(st.booleans())
    returns = make_returns(n, seed)
    ids = [*returns.columns, *([CASH_ID] if include_cash else [])]
    asset_class = {i: draw(st.sampled_from(CLASSES)) for i in returns.columns}
    if include_cash:
        asset_class[CASH_ID] = "cash"

    bounds: dict[str, tuple[float, float]] = {}
    for i in ids:
        if draw(st.booleans()):
            lo = draw(st.floats(0, 0.15))
            hi = draw(st.floats(max(lo, 0.05), 1))
            bounds[i] = (lo, hi)
    class_bounds: dict[str, tuple[float, float]] = {}
    for cls in {*asset_class.values()}:
        if draw(st.booleans()):
            lo = draw(st.floats(0, 0.3))
            hi = draw(st.floats(lo, 1))
            class_bounds[cls] = (lo, hi)
    objective = draw(
        st.sampled_from(["max_sharpe", "min_volatility", "efficient_risk", "efficient_return"])
    )
    target = draw(st.floats(0.02, 0.4)) if objective.startswith("efficient") else None
    return returns, Constraints(asset_class, bounds, class_bounds), include_cash, objective, target


@settings(max_examples=150, deadline=None, suppress_health_check=[HealthCheck.too_slow])
@given(problems())
def test_constraints_are_always_respected(
    problem: tuple[pd.DataFrame, Constraints, bool, str, float | None],
) -> None:
    returns, c, include_cash, objective, target = problem
    ids = [*returns.columns, *([CASH_ID] if include_cash else [])]
    model = build_model(
        returns,
        periods_per_year=52,
        returns_model="mean_historical",
        risk_model="ledoit_wolf",
        rf=0.02,
        include_cash=include_cash,
    )
    try:
        w = solve(model, c, objective, rf=0.02, target=target)  # type: ignore[arg-type]
    except OptimizeError as err:
        if err.code == "INFEASIBLE_CONSTRAINTS":
            if objective.startswith("efficient"):
                return  # the target itself may be out of reach under feasible bounds
            assert not lp_feasible(ids, c), (
                "reported infeasible but the LP oracle found a portfolio"
            )
            return
        assert err.code == "NO_POSITIVE_EXCESS_RETURN" and objective == "max_sharpe", err.code
        assert lp_feasible(ids, c)
        return
    assert lp_feasible(ids, c)
    assert_respects(dict(zip(model.ids, w, strict=True)), c)


@settings(max_examples=40, deadline=None)
@given(st.integers(2, 10), st.integers(0, 10_000), st.floats(0, 1))
def test_targets_are_met_when_reachable(n: int, seed: int, where: float) -> None:
    returns = make_returns(n, seed)
    c = Constraints({i: "us_equity" for i in returns.columns})
    result = optimize(
        returns, periods_per_year=52, constraints=c, objective="min_volatility", rf=0.0
    )
    vols = [v for v, _ in result.frontier]
    rets = [r for _, r in result.frontier]
    target_ret = min(rets) + where * (max(rets) - min(rets))
    r = optimize(
        returns,
        periods_per_year=52,
        constraints=c,
        objective="efficient_return",
        rf=0.0,
        target=target_ret,
        with_frontier=False,
    )
    assert r.performance[0] >= target_ret - 1e-4
    target_vol = min(vols) + where * (max(vols) - min(vols))
    r = optimize(
        returns,
        periods_per_year=52,
        constraints=c,
        objective="efficient_risk",
        rf=0.0,
        target=target_vol,
        with_frontier=False,
    )
    assert r.performance[1] <= target_vol + 1e-4


def test_max_sharpe_and_min_vol_bracket_the_frontier() -> None:
    returns = make_returns(8, 42)
    c = Constraints({i: "us_equity" for i in returns.columns}, class_bounds={"us_equity": (0, 1)})
    rf = 0.02
    sharpe = optimize(returns, periods_per_year=52, constraints=c, objective="max_sharpe", rf=rf)
    minvol = optimize(
        returns, periods_per_year=52, constraints=c, objective="min_volatility", rf=rf
    )
    assert len(sharpe.frontier) >= 45
    for vol, ret in sharpe.frontier:
        assert sharpe.performance[2] is not None
        assert (ret - rf) / vol <= sharpe.performance[2] + 1e-4
        assert minvol.performance[1] <= vol + 1e-5
    rets = [r for _, r in sharpe.frontier]
    assert rets == sorted(rets)


def test_cash_is_riskless_and_kept_at_its_floor_for_max_sharpe() -> None:
    returns = make_returns(5, 7)
    cls = {i: "us_equity" for i in returns.columns} | {CASH_ID: "cash"}
    c = Constraints(cls, bounds={CASH_ID: (0.1, 1)})
    r = optimize(
        returns,
        periods_per_year=52,
        constraints=c,
        objective="max_sharpe",
        rf=0.02,
        include_cash=True,
    )
    # Sharpe is the same at any cash weight; the tie-break holds it at the floor to solver tolerance
    assert r.weights[CASH_ID] == pytest.approx(0.1, abs=1e-4)
    assert r.assets[CASH_ID] == (0.02, 0.0)
    unconstrained = optimize(
        returns,
        periods_per_year=52,
        constraints=Constraints(cls),
        objective="min_volatility",
        rf=0.02,
        include_cash=True,
    )
    assert unconstrained.weights[CASH_ID] == pytest.approx(1, abs=1e-4)  # optimality tolerance


def test_infeasible_and_unsupported_requests_are_explained() -> None:
    returns = make_returns(3, 1)
    cls = {i: "us_equity" for i in returns.columns}
    with pytest.raises(OptimizeError) as e:
        optimize(
            returns,
            periods_per_year=52,
            objective="min_volatility",
            rf=0,
            constraints=Constraints(cls, bounds={i: (0, 0.2) for i in cls}),
        )
    assert e.value.code == "INFEASIBLE_CONSTRAINTS"
    with pytest.raises(OptimizeError) as e:
        optimize(
            returns,
            periods_per_year=52,
            objective="min_volatility",
            rf=0,
            constraints=Constraints(cls, class_bounds={"gold": (0.1, 0.5)}),
        )
    assert e.value.code == "INFEASIBLE_CONSTRAINTS"
    with pytest.raises(OptimizeError) as e:
        optimize(
            returns,
            periods_per_year=52,
            objective="hrp",
            rf=0,
            constraints=Constraints(cls, bounds={"a0": (0, 0.5)}),
        )
    assert e.value.code == "UNSUPPORTED_CONSTRAINTS"
    with pytest.raises(OptimizeError) as e:
        optimize(
            returns,
            periods_per_year=52,
            objective="max_sharpe",
            rf=5.0,
            constraints=Constraints(cls),
        )
    assert e.value.code == "NO_POSITIVE_EXCESS_RETURN"


def test_hrp_is_long_only_and_favours_low_risk() -> None:
    rng = np.random.default_rng(3)
    returns = pd.DataFrame(rng.normal(0, [0.01, 0.02, 0.04], (300, 3)), columns=list("abc"))
    w = hrp_weights(returns)
    assert sum(w.values()) == pytest.approx(1)
    assert w["a"] > w["b"] > w["c"] > 0


@pytest.mark.parametrize("objective", ["max_sharpe", "min_volatility", "efficient_risk", "hrp"])
def test_ten_assets_under_one_second(objective: str) -> None:
    returns = make_returns(10, 99, periods=260)
    cls = {i: CLASSES[k % 5] for k, i in enumerate(returns.columns)}
    c = (
        Constraints(cls)
        if objective == "hrp"
        else Constraints(cls, bounds={"a0": (0, 0.3)}, class_bounds={"crypto": (0, 0.1)})
    )
    optimize(
        returns, periods_per_year=52, constraints=c, objective="min_volatility", rf=0.02
    )  # warm
    t = time.perf_counter()
    optimize(
        returns,
        periods_per_year=52,
        constraints=c,
        objective=objective,  # type: ignore[arg-type]
        rf=0.02,
        target=0.2 if objective == "efficient_risk" else None,
        current_weights={i: 0.1 for i in cls},
    )
    assert time.perf_counter() - t < 1.0


@pytest.mark.parametrize("n", [2, 3, 8])
def test_ledoit_wolf_keeps_each_assets_own_volatility(n: int) -> None:
    """Shrinkage acts on correlations only: per-asset volatility stays the sample one.

    The constant-variance target used to be taken whole for small universes, giving every asset
    the same volatility (GOLD 15.99% and PTT 17.31% both showed 16.63%).
    """
    rng = np.random.default_rng(7)
    scales = np.linspace(0.01, 0.05, n)
    data = rng.normal(0.002, 1.0, (261, n)) * scales
    returns = pd.DataFrame(data, columns=[f"a{i}" for i in range(n)])
    model = build_model(
        returns,
        periods_per_year=52,
        returns_model="mean_historical",
        risk_model="ledoit_wolf",
        rf=0.02,
        include_cash=False,
    )
    sample = returns.std().to_numpy() * np.sqrt(52)
    shrunk = np.sqrt(np.diag(model.cov))
    np.testing.assert_allclose(shrunk, sample, rtol=1e-6)
    assert np.ptp(shrunk) > 0.1


def test_a_tiny_floor_inside_a_class_capped_at_zero_is_solved() -> None:
    """Found by the property test: a 0.0001% floor inside a class capped at 0% passes the
    feasibility check (within tolerance), so the solver must not call it infeasible or stall."""
    returns = make_returns(5, 11)
    model = build_model(
        returns, periods_per_year=52, returns_model="mean_historical",
        risk_model="ledoit_wolf", rf=0.02, include_cash=False,
    )  # fmt: skip
    classes = {"a0": "th_equity", "a1": "th_equity", "a2": "th_equity"}
    c = Constraints(
        {**classes, "a3": "us_equity", "a4": "us_equity"},
        {"a1": (1e-6, 1.0)},
        {"th_equity": (0.0, 0.0)},
    )
    w = dict(zip(model.ids, solve(model, c, "min_volatility", rf=0.02), strict=True))
    assert_respects(w, c)


def test_cash_pinned_at_zero_still_gets_a_max_sharpe_answer() -> None:
    """Found by the property test: a zero-variance cash column fixed at 0% made Clarabel report
    the homogenised max-Sharpe problem infeasible; the fallback solver answers it."""
    returns = make_returns(2, 404)
    model = build_model(
        returns, periods_per_year=52, returns_model="mean_historical",
        risk_model="ledoit_wolf", rf=0.02, include_cash=True,
    )  # fmt: skip
    c = Constraints({"a0": "us_equity", "a1": "us_equity", CASH_ID: "cash"}, {}, {"cash": (0, 0)})
    w = solve(model, c, "max_sharpe", rf=0.02)
    assert w.tolist() == pytest.approx([0.0, 1.0, 0.0], abs=1e-6)
