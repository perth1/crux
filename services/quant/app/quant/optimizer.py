"""Mean-variance optimizer and efficient frontier (PLAN.md §6.2).

Expected returns and covariance come from PyPortfolioOpt; HRP is implemented here (PyPortfolioOpt's
HRPOpt breaks on current SciPy). The constrained problems are written
directly in cvxpy so that every objective honours the same constraints (per-asset bounds and
per-class bounds), cash can sit in the portfolio as a zero-risk asset, and the 50-point frontier
re-solves one parameterised problem instead of building 50.

Weights are fractions of the whole portfolio and always sum to 1 (long-only).
"""

import warnings
from collections.abc import Mapping
from dataclasses import dataclass, field
from typing import Literal

import cvxpy as cp
import numpy as np
import pandas as pd
from pypfopt import expected_returns, risk_models
from scipy.cluster.hierarchy import leaves_list, linkage
from scipy.spatial.distance import squareform

Objective = Literal["max_sharpe", "min_volatility", "efficient_risk", "efficient_return", "hrp"]
ReturnsModel = Literal["mean_historical", "ema_historical", "capm"]
RiskModel = Literal["ledoit_wolf", "sample"]

CASH_ID = "cash"
"""Pseudo-asset for the portfolio's cash: return = risk-free rate, volatility 0 (PLAN.md §6.1)."""
FRONTIER_POINTS = 50
TOL = 1e-6
MAX_VIOLATION = 1e-4
"""A solver answer that breaks a constraint by more than this is reported as a failure."""
MIN_EXCESS_RETURN = 1e-4
"""Max Sharpe needs an allowed portfolio expected to beat the risk-free rate by 0.01% a year: below
that the homogenised problem (scaled by 1 / excess) is too ill-conditioned to solve reliably."""
SCALE = 1e3
"""Variance terms are multiplied by this inside the solver: portfolio variances near zero (cash)
otherwise fall inside the solver's absolute tolerance and the weights come back slightly off."""
_SOLVER = cp.CLARABEL
_FALLBACK = cp.SCS
_FALLBACK_OPTIONS = {"eps_abs": 1e-9, "eps_rel": 1e-9, "max_iters": 100_000}


class OptimizeError(Exception):
    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code
        self.message = message


@dataclass(frozen=True)
class Constraints:
    """Bounds are inclusive fractions of the portfolio. Missing assets/classes are unbounded."""

    asset_class: Mapping[str, str]  # asset id -> class it counts toward
    bounds: Mapping[str, tuple[float, float]] = field(default_factory=dict)
    class_bounds: Mapping[str, tuple[float, float]] = field(default_factory=dict)

    def bounds_of(self, asset_id: str) -> tuple[float, float]:
        return self.bounds.get(asset_id, (0.0, 1.0))

    @property
    def has_custom_bounds(self) -> bool:
        return any(b != (0.0, 1.0) for b in self.bounds.values()) or any(
            b != (0.0, 1.0) for b in self.class_bounds.values()
        )


@dataclass(frozen=True)
class Model:
    """Annualised expected returns and covariance, cash (if any) last."""

    ids: list[str]
    mu: np.ndarray
    cov: np.ndarray

    def performance(self, w: np.ndarray, rf: float) -> tuple[float, float, float | None]:
        ret = float(self.mu @ w)
        vol = float(np.sqrt(max(float(w @ self.cov @ w), 0.0)))
        # Below 0.01% a year the portfolio is effectively riskless and a Sharpe ratio is noise.
        return ret, vol, ((ret - rf) / vol if vol > 1e-4 else None)


@dataclass
class Result:
    weights: dict[str, float]
    performance: tuple[float, float, float | None]
    frontier: list[tuple[float, float]]  # (vol, ret)
    current: tuple[float, float, float | None] | None
    assets: dict[str, tuple[float, float]]  # id -> (exp return, vol)
    warnings: list[str]


def build_model(
    returns: pd.DataFrame,
    *,
    periods_per_year: int,
    returns_model: ReturnsModel,
    risk_model: RiskModel,
    rf: float,
    include_cash: bool,
) -> Model:
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        if returns_model == "mean_historical":
            mu = expected_returns.mean_historical_return(
                returns, returns_data=True, frequency=periods_per_year
            )
        elif returns_model == "ema_historical":
            mu = expected_returns.ema_historical_return(
                returns, returns_data=True, frequency=periods_per_year, span=periods_per_year
            )
        else:
            mu = expected_returns.capm_return(
                returns, returns_data=True, frequency=periods_per_year, risk_free_rate=rf
            )
        if risk_model == "ledoit_wolf":
            # Shrink correlations toward their average, keep each asset's own variance. The
            # default target (one common variance, zero correlation) is often taken whole
            # (delta = 1) for the 2-5 asset portfolios people hold, which gives every asset
            # the same volatility and erases diversification.
            cov = risk_models.CovarianceShrinkage(
                returns, returns_data=True, frequency=periods_per_year
            ).ledoit_wolf(shrinkage_target="constant_correlation")
        else:
            cov = risk_models.sample_cov(returns, returns_data=True, frequency=periods_per_year)

    ids = list(returns.columns)
    mu_v = mu.reindex(ids).to_numpy(dtype=float)
    cov_m = cov.reindex(index=ids, columns=ids).to_numpy(dtype=float)
    if include_cash:
        ids = [*ids, CASH_ID]
        mu_v = np.append(mu_v, rf)
        n = len(ids)
        padded = np.zeros((n, n))
        padded[: n - 1, : n - 1] = cov_m
        cov_m = padded
    cov_m = (cov_m + cov_m.T) / 2
    return Model(ids=ids, mu=mu_v, cov=cov_m)


def _check_feasible(model: Model, c: Constraints) -> None:
    lo = np.array([c.bounds_of(i)[0] for i in model.ids])
    hi = np.array([c.bounds_of(i)[1] for i in model.ids])
    if np.any(lo > hi + TOL) or lo.sum() > 1 + TOL or hi.sum() < 1 - TOL:
        raise OptimizeError("INFEASIBLE_CONSTRAINTS", "asset bounds cannot add up to 100%")
    for cls, (clo, chi) in c.class_bounds.items():
        members = [k for k, i in enumerate(model.ids) if c.asset_class.get(i) == cls]
        cap = hi[members].sum() if members else 0.0
        floor = lo[members].sum() if members else 0.0
        if clo > chi + TOL or clo > cap + TOL or chi < floor - TOL:
            raise OptimizeError("INFEASIBLE_CONSTRAINTS", f"bounds of class {cls} cannot be met")


def _constraints(
    model: Model, c: Constraints, w: cp.Variable, k: cp.Expression | float = 1.0
) -> list[cp.Constraint]:
    """sum(w) = k and every bound scaled by k (k = 1 except in the max-Sharpe reformulation).

    _check_feasible lets a bound miss by up to TOL; floors are snapped here so the solver agrees,
    e.g. an asset floor of 0.0001% inside a class capped at 0% (otherwise "infeasible", or a stall
    on the degenerate problem). Ceilings stay exact, so the weights still add up to 100%.
    """
    lo = np.array([c.bounds_of(i)[0] for i in model.ids])
    hi = np.array([c.bounds_of(i)[1] for i in model.ids])
    lo = np.where(lo <= TOL, 0.0, np.minimum(lo, hi))
    cons: list[cp.Constraint] = [cp.sum(w) == k, w >= k * lo, w <= k * hi]
    for cls, (clo, chi) in c.class_bounds.items():
        mask = np.array([1.0 if c.asset_class.get(i) == cls else 0.0 for i in model.ids])
        if mask.any():
            floor = 0.0 if clo <= TOL else min(clo, chi)
            cons += [mask @ w >= k * floor, mask @ w <= k * chi]
        elif clo > TOL:
            raise OptimizeError("INFEASIBLE_CONSTRAINTS", f"no asset in class {cls}")
    return cons


def _solve(problem: cp.Problem) -> None:
    """Clarabel first; SCS (slower, first-order) when Clarabel fails, stalls, calls the problem
    infeasible or returns a point that breaks a constraint by more than TOL: it can do each on
    ill-conditioned problems (a zero-variance cash column pinned at 0%, a Sharpe homogenised by a
    small excess return). _check_feasible has already ruled out bounds that cannot be met. When
    neither is exact, the point that breaks the constraints least is kept."""
    error: cp.error.SolverError | None = None
    best: tuple[float, str, dict[cp.Variable, object]] | None = None
    for solver, options in ((_SOLVER, {}), (_FALLBACK, _FALLBACK_OPTIONS)):
        try:
            problem.solve(solver=solver, **options)
        except cp.error.SolverError as exc:
            error = exc
            continue
        if problem.status not in (cp.OPTIMAL, cp.OPTIMAL_INACCURATE):
            continue
        violation = _max_violation(problem)
        if best is None or violation < best[0]:
            best = (violation, problem.status, {v: v.value for v in problem.variables()})
        if violation <= TOL:
            break
    if best is not None:
        for var, value in best[2].items():
            var.value = value
        if best[0] > MAX_VIOLATION:
            raise OptimizeError("SOLVER_FAILED", "the optimizer did not reach an exact answer")
        return
    if problem.status in (cp.INFEASIBLE, cp.INFEASIBLE_INACCURATE):
        raise OptimizeError("INFEASIBLE_CONSTRAINTS", "no portfolio satisfies the constraints")
    if problem.status is None:
        raise OptimizeError("SOLVER_FAILED", "the optimizer did not converge") from error
    raise OptimizeError("SOLVER_FAILED", f"optimizer status: {problem.status}")


def _max_violation(problem: cp.Problem) -> float:
    try:
        return max((float(np.max(con.violation())) for con in problem.constraints), default=0.0)
    except ValueError:  # no value (the solver returned none)
        return float("inf")


def _risk(model: Model, w: cp.Expression) -> cp.Expression:
    """Portfolio variance times SCALE."""
    return cp.quad_form(w, cp.psd_wrap(model.cov * SCALE))


def solve(
    model: Model,
    c: Constraints,
    objective: Objective,
    *,
    rf: float,
    target: float | None = None,
    l2_gamma: float = 0.0,
    returns: pd.DataFrame | None = None,
) -> np.ndarray:
    _check_feasible(model, c)
    n = len(model.ids)
    w = cp.Variable(n)
    l2 = SCALE * l2_gamma * cp.sum_squares(w)

    if objective == "hrp":
        if c.has_custom_bounds:
            raise OptimizeError("UNSUPPORTED_CONSTRAINTS", "HRP does not support weight bounds")
        if returns is None:
            raise OptimizeError("SOLVER_FAILED", "HRP needs returns")
        hrp = hrp_weights(returns)
        return np.array([float(hrp.get(i, 0.0)) for i in model.ids])

    if objective == "min_volatility":
        prob = cp.Problem(cp.Minimize(_risk(model, w) + l2), _constraints(model, c, w))
    elif objective == "efficient_return":
        if target is None:
            raise OptimizeError("VALIDATION_ERROR", "target return is required")
        cons = [*_constraints(model, c, w), model.mu @ w >= target]
        prob = cp.Problem(cp.Minimize(_risk(model, w) + l2), cons)
    elif objective == "efficient_risk":
        if target is None:
            raise OptimizeError("VALIDATION_ERROR", "target volatility is required")
        cons = [*_constraints(model, c, w), _risk(model, w) <= SCALE * target**2]
        prob = cp.Problem(cp.Maximize(model.mu @ w - l2 / SCALE), cons)
    else:  # max_sharpe: homogenised (w = y / k), so the problem stays convex
        excess = model.mu - rf
        # Sharpe is defined only if some allowed portfolio beats the risk-free rate.
        best = cp.Problem(cp.Maximize(excess @ w), _constraints(model, c, w))
        _solve(best)
        if best.value is None or best.value <= MIN_EXCESS_RETURN:
            raise OptimizeError(
                "NO_POSITIVE_EXCESS_RETURN",
                "no portfolio allowed by the constraints is expected to beat the risk-free rate",
            )
        k = cp.Variable(nonneg=True)
        # Cash leaves the Sharpe ratio unchanged at any weight; a tiny cost keeps it at its minimum.
        cash_cost = sum(
            (SCALE * 1e-6 * w[j] for j, i in enumerate(model.ids) if i == CASH_ID), cp.Constant(0)
        )
        cons = [*_constraints(model, c, w, k), excess @ w == 1]
        prob = cp.Problem(cp.Minimize(_risk(model, w) + l2 + cash_cost), cons)
        _solve(prob)
        if k.value is None or k.value <= TOL:
            raise OptimizeError("SOLVER_FAILED", "max Sharpe did not converge")
        return _clean(np.asarray(w.value) / float(k.value), model, c)

    _solve(prob)
    return _clean(np.asarray(w.value), model, c)


def hrp_weights(returns: pd.DataFrame) -> dict[str, float]:
    """Hierarchical Risk Parity (López de Prado, 2016): single-linkage clustering on correlation
    distance, quasi-diagonal ordering, then recursive bisection by inverse-variance cluster risk."""
    ids = list(returns.columns)
    if len(ids) == 1:
        return {ids[0]: 1.0}
    cov = returns.cov().to_numpy(dtype=float)
    std = np.sqrt(np.clip(np.diag(cov), 1e-18, None))
    corr = np.clip(cov / np.outer(std, std), -1.0, 1.0)
    dist = np.sqrt(np.clip((1.0 - corr) / 2.0, 0.0, None))
    np.fill_diagonal(dist, 0.0)
    order = list(leaves_list(linkage(squareform(dist, checks=False), method="single")))

    def cluster_var(members: list[int]) -> float:
        sub = cov[np.ix_(members, members)]
        ivp = 1.0 / np.clip(np.diag(sub), 1e-18, None)
        ivp /= ivp.sum()
        return float(ivp @ sub @ ivp)

    w = np.ones(len(ids))
    clusters = [order]
    while clusters:
        nxt: list[list[int]] = []
        for cl in clusters:
            if len(cl) < 2:
                continue
            left, right = cl[: len(cl) // 2], cl[len(cl) // 2 :]
            v_left, v_right = cluster_var(left), cluster_var(right)
            alpha = 1.0 - v_left / (v_left + v_right)
            w[left] *= alpha
            w[right] *= 1.0 - alpha
            nxt += [left, right]
        clusters = nxt
    return {i: float(x) for i, x in zip(ids, w / w.sum(), strict=True)}


def _clean(w: np.ndarray, model: Model, c: Constraints) -> np.ndarray:
    """Solver noise → exact bounds: clip to each asset's bounds and drop dust."""
    lo = np.array([c.bounds_of(i)[0] for i in model.ids])
    hi = np.array([c.bounds_of(i)[1] for i in model.ids])
    w = np.clip(w, lo, hi)
    w[np.abs(w) < 1e-6] = 0.0
    return w


def frontier(
    model: Model, c: Constraints, points: int = FRONTIER_POINTS
) -> list[tuple[float, float]]:
    """(vol, ret) from the minimum-volatility portfolio up to the highest attainable return."""
    _check_feasible(model, c)
    n = len(model.ids)
    w = cp.Variable(n)
    base = _constraints(model, c, w)

    low = cp.Problem(cp.Minimize(_risk(model, w)), base)
    _solve(low)
    r_min = float(model.mu @ w.value)
    high = cp.Problem(cp.Maximize(model.mu @ w), base)
    _solve(high)
    r_max = float(model.mu @ w.value)

    target = cp.Parameter()
    prob = cp.Problem(cp.Minimize(_risk(model, w)), [*base, model.mu @ w >= target])
    out: list[tuple[float, float]] = []
    for r in np.linspace(r_min, r_max, points):
        target.value = float(r)
        try:
            prob.solve(solver=_SOLVER)
        except cp.error.SolverError:
            continue
        if prob.status in (cp.OPTIMAL, cp.OPTIMAL_INACCURATE) and w.value is not None:
            wv = np.asarray(w.value)
            ret, vol, _ = model.performance(wv, 0.0)
            out.append((vol, ret))
    return out


def optimize(
    returns: pd.DataFrame,
    *,
    periods_per_year: int,
    constraints: Constraints,
    objective: Objective,
    rf: float,
    returns_model: ReturnsModel = "mean_historical",
    risk_model: RiskModel = "ledoit_wolf",
    include_cash: bool = False,
    target: float | None = None,
    l2_gamma: float = 0.0,
    current_weights: Mapping[str, float] | None = None,
    with_frontier: bool = True,
    with_weights: bool = True,
) -> Result:
    model = build_model(
        returns,
        periods_per_year=periods_per_year,
        returns_model=returns_model,
        risk_model=risk_model,
        rf=rf,
        include_cash=include_cash,
    )
    notes: list[str] = []
    weights: dict[str, float] = {}
    perf: tuple[float, float, float | None] = (0.0, 0.0, None)
    if with_weights:
        w = solve(
            model, constraints, objective, rf=rf, target=target, l2_gamma=l2_gamma, returns=returns
        )
        weights = {i: float(x) for i, x in zip(model.ids, w, strict=True)}
        perf = model.performance(w, rf)
        if objective == "hrp" and include_cash:
            notes.append("HRP allocates only risky assets; cash is set to 0")

    current = None
    if current_weights:
        cw = np.array([current_weights.get(i, 0.0) for i in model.ids])
        total = cw.sum()
        if total > TOL:
            current = model.performance(cw / total, rf)
            if abs(total - 1) > 1e-4:
                notes.append(
                    "Current weights cover only the assets with enough history (rescaled to 100%)"
                )

    assets = {
        i: (float(model.mu[k]), float(np.sqrt(max(model.cov[k, k], 0.0))))
        for k, i in enumerate(model.ids)
    }
    return Result(
        weights=weights,
        performance=perf,
        frontier=frontier(model, constraints) if with_frontier else [],
        current=current,
        assets=assets,
        warnings=notes,
    )
