"""Monte Carlo simulation of a fixed-weight portfolio's value (PLAN.md §6.4).

Two ways to draw each period's asset returns:
- `gbm_correlated`: log returns ~ N(mu, Sigma) estimated from history; correlated shocks come from
  the Cholesky factor of Sigma (an eigen square root if Sigma is only semi-definite).
- `bootstrap`: whole historical periods drawn with replacement, which keeps the assets'
  co-movement and fat tails exactly as they happened.

The portfolio is rebalanced to its weights every period, and a monthly contribution (if any) is
added at month ends and invested at the same weights. Paths are simulated period by period so
memory stays O(paths * assets) at any horizon, and the same seed always gives the same result.
"""

import math
from dataclasses import dataclass
from typing import Literal

import numpy as np
import pandas as pd

from app.quant.risk import cash_return

Method = Literal["gbm_correlated", "bootstrap"]
PERCENTILES = (5, 25, 50, 75, 95)
CONFIDENCE = 0.95
MAX_POINTS = 260
"""Fan-chart points returned: every period up to 5 years of weeks, then evenly thinned."""
HISTOGRAM_BINS = 40
_CHUNK_ELEMENTS = 4_000_000
"""Normal draws generated per batch (32 MB of float64)."""


@dataclass(frozen=True)
class Simulation:
    seed: int
    steps: int
    point_steps: list[int]  # period index of each fan-chart point (0 = today)
    percentiles: np.ndarray  # (len(point_steps), len(PERCENTILES)) portfolio values
    invested: list[float]  # money put in up to each point (initial + contributions)
    final: np.ndarray  # (paths,) value at the horizon

    @property
    def invested_total(self) -> float:
        return self.invested[-1]


@dataclass(frozen=True)
class Summary:
    mean: float
    median: float
    p5: float
    p95: float
    var: float  # money lost at the 5th percentile vs. money invested, >= 0
    cvar: float  # mean loss of the paths at or below the 5th percentile, >= 0
    prob_loss: float  # share of paths ending below the money invested


def _sqrt_cov(cov: np.ndarray) -> np.ndarray:
    """A matrix L with L Lᵀ = cov (Cholesky, or a symmetric square root when cov is singular)."""
    try:
        return np.linalg.cholesky(cov)
    except np.linalg.LinAlgError:
        vals, vecs = np.linalg.eigh((cov + cov.T) / 2)
        return np.asarray(vecs * np.sqrt(np.clip(vals, 0.0, None)))


def _months_done(step: int, periods_per_year: int) -> int:
    return (step * 12) // periods_per_year


def point_steps(steps: int, max_points: int = MAX_POINTS) -> list[int]:
    stride = max(1, math.ceil(steps / max_points))
    out = list(range(0, steps + 1, stride))
    if out[-1] != steps:
        out.append(steps)
    return out


def new_seed() -> int:
    return int(np.random.SeedSequence().entropy % 2**32)  # type: ignore[operator]


def simulate(
    returns: pd.DataFrame,
    weights: dict[str, float],
    *,
    rf: float,
    periods_per_year: int,
    initial_value: float,
    monthly_contribution: float = 0.0,
    horizon_years: int = 1,
    n_paths: int = 10_000,
    method: Method = "gbm_correlated",
    seed: int | None = None,
) -> Simulation:
    """Simulates `n_paths` values of the portfolio `weights` (fractions summing to 1, `cash` for
    cash) over `horizon_years`, from the risky assets' historical `returns` (simple, per period)."""
    ppy = periods_per_year
    seed = new_seed() if seed is None else seed
    rng = np.random.default_rng(seed)
    steps = horizon_years * ppy
    ids = list(returns.columns)
    w = np.array([weights.get(c, 0.0) for c in ids])
    cash_part = weights.get("cash", 0.0) * cash_return(rf, ppy)
    hist = returns.to_numpy(dtype=float)

    if method == "gbm_correlated":
        log_r = np.log1p(hist)
        mu = log_r.mean(axis=0)
        cov = np.atleast_2d(np.cov(log_r, rowvar=False, ddof=1))
        chol_t = _sqrt_cov(cov).T
        k = len(ids)
        chunk = max(1, _CHUNK_ELEMENTS // (n_paths * k))
    else:
        hist_port = hist @ w + cash_part
        chunk = max(1, _CHUNK_ELEMENTS // n_paths)

    points = point_steps(steps)
    wanted = set(points)
    pct = np.empty((len(points), len(PERCENTILES)))
    invested: list[float] = []
    value = np.full(n_paths, float(initial_value))
    row = 0

    def record(step: int) -> None:
        nonlocal row
        pct[row] = np.percentile(value, PERCENTILES)
        invested.append(initial_value + monthly_contribution * _months_done(step, ppy))
        row += 1

    record(0)
    step = 0
    while step < steps:
        n = min(chunk, steps - step)
        if method == "gbm_correlated":
            z = rng.standard_normal((n, n_paths, len(ids)))
            port = np.expm1(mu + z @ chol_t) @ w + cash_part  # (n, paths)
        else:
            port = hist_port[rng.integers(0, len(hist_port), size=(n, n_paths))]
        for i in range(n):
            step += 1
            value *= 1 + port[i]
            if monthly_contribution:
                months = _months_done(step, ppy) - _months_done(step - 1, ppy)
                if months:
                    value += monthly_contribution * months
            if step in wanted:
                record(step)

    return Simulation(
        seed=seed,
        steps=steps,
        point_steps=points,
        percentiles=pct,
        invested=invested,
        final=value,
    )


def summarise(sim: Simulation) -> Summary:
    final = sim.final
    invested = sim.invested_total
    q = float(np.percentile(final, (1 - CONFIDENCE) * 100))
    tail = final[final <= q]
    return Summary(
        mean=float(final.mean()),
        median=float(np.median(final)),
        p5=q,
        p95=float(np.percentile(final, CONFIDENCE * 100)),
        var=max(invested - q, 0.0),
        cvar=max(invested - float(tail.mean()), 0.0),
        prob_loss=float(np.mean(final < invested)),
    )


def histogram(final: np.ndarray, bins: int = HISTOGRAM_BINS) -> tuple[list[float], list[int]]:
    """Bin edges and counts of the final values; the outer 0.5% on each side go into the end bins
    so a few extreme paths do not squash the chart."""
    lo, hi = (float(x) for x in np.percentile(final, [0.5, 99.5]))
    if hi - lo <= 1e-9 * max(1.0, abs(hi)):
        return [lo, hi], [len(final)]
    counts, edges = np.histogram(np.clip(final, lo, hi), bins=bins, range=(lo, hi))
    return [float(e) for e in edges], [int(c) for c in counts]
