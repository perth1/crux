"""Rebalancing backtest (PLAN.md §6.3): the same target mix held under different policies.

At the start the whole capital is invested at the target weights. Each period every holding grows
by its return (cash by the risk-free rate). At the end of a period a policy may trade back to the
targets:
- `none`: buy & hold, never trades again;
- `calendar`: at the last period of every month / quarter / year;
- `threshold`: when any weight is more than `band` (absolute, 0.05 = 5 points) off its target.
Nothing is traded in the final period.

Transaction cost is `cost_bps` of the value bought or sold of every non-cash asset, the initial
purchase included, and is paid out of the portfolio. Trading back to the targets after paying the
cost is solved by fixed-point iteration (the cost depends on the post-cost value).
"""

from dataclasses import dataclass
from datetime import date
from typing import Literal

import numpy as np
import pandas as pd

from app.quant.optimizer import CASH_ID
from app.quant.risk import ReturnStats, return_stats, with_cash

CalendarFrequency = Literal["monthly", "quarterly", "yearly"]
MAX_POINTS = 400
"""Equity-curve points returned per policy: every period up to that, then evenly thinned."""
_ITERATIONS = 50


@dataclass(frozen=True)
class Policy:
    kind: Literal["none", "calendar", "threshold"]
    frequency: CalendarFrequency | None = None
    band: float | None = None

    @property
    def key(self) -> str:
        if self.kind == "calendar":
            return f"calendar:{self.frequency}"
        if self.kind == "threshold":
            return f"threshold:{self.band:g}"
        return "none"


@dataclass(frozen=True)
class PolicyResult:
    policy: Policy
    values: np.ndarray  # portfolio value at the start and after each period, THB
    stats: ReturnStats
    rebalances: int
    turnover: float  # sum over rebalances of half the traded value / portfolio value
    total_cost: float  # THB, the initial purchase included
    final_weights: dict[str, float]

    @property
    def final_value(self) -> float:
        return float(self.values[-1])


def _period_key(d: pd.Timestamp, frequency: CalendarFrequency) -> tuple[int, int]:
    if frequency == "monthly":
        return d.year, d.month
    if frequency == "quarterly":
        return d.year, (d.month - 1) // 3
    return d.year, 0


def calendar_ends(index: pd.DatetimeIndex, frequency: CalendarFrequency) -> np.ndarray:
    """True at the last period of each month / quarter / year in `index` (False at the final one,
    whose month may not be over)."""
    keys = [_period_key(pd.Timestamp(d), frequency) for d in index]
    ends = np.array([keys[i] != keys[i + 1] for i in range(len(keys) - 1)] + [False])
    return ends


def _trade_to(
    holdings: np.ndarray, target: np.ndarray, costly: np.ndarray, cost: float
) -> tuple[np.ndarray, float]:
    """Holdings at `target` weights after paying `cost` on the non-cash value traded."""
    value = float(holdings.sum())
    after = value
    for _ in range(_ITERATIONS):
        traded = float(np.abs(target * after - holdings)[costly].sum())
        nxt = value - cost * traded
        if abs(nxt - after) <= 1e-12 * max(value, 1.0):
            after = nxt
            break
        after = nxt
    return target * after, value - after


def run_policy(
    frame: pd.DataFrame,
    target: np.ndarray,
    policy: Policy,
    *,
    initial_capital: float,
    cost: float,
    rf: float,
    periods_per_year: int,
) -> PolicyResult:
    """`frame`: simple returns per period, columns aligned with `target` (cash column included)."""
    r = frame.to_numpy(dtype=float)
    costly = np.array([c != CASH_ID for c in frame.columns])
    # Buying from nothing has a closed form: V0 = capital / (1 + cost x non-cash share).
    risky_share = float(target[costly].sum())
    start_value = initial_capital / (1 + cost * risky_share)
    holdings = target * start_value
    paid = initial_capital - start_value

    ends = (
        calendar_ends(pd.DatetimeIndex(frame.index), policy.frequency)
        if policy.kind == "calendar" and policy.frequency is not None
        else np.zeros(len(r), dtype=bool)
    )
    band = policy.band if policy.kind == "threshold" and policy.band is not None else np.inf
    values = np.empty(len(r) + 1)
    values[0] = initial_capital
    rebalances = 0
    turnover = 0.0
    last = len(r) - 1
    for t in range(len(r)):
        holdings = holdings * (1 + r[t])
        value = float(holdings.sum())
        trade = False
        if t < last and value > 0:
            drift = float(np.max(np.abs(holdings / value - target)))
            trade = bool(ends[t]) or drift > band + 1e-12
        if trade:
            new, c = _trade_to(holdings, target, costly, cost)
            turnover += float(np.abs(new - holdings).sum()) / 2 / value
            holdings = new
            paid += c
            rebalances += 1
        values[t + 1] = float(holdings.sum())

    period_returns = pd.Series(values[1:] / values[:-1] - 1, index=frame.index)
    final = float(holdings.sum())
    return PolicyResult(
        policy=policy,
        values=values,
        stats=return_stats(period_returns, rf=rf, periods_per_year=periods_per_year),
        rebalances=rebalances,
        turnover=turnover,
        total_cost=paid,
        final_weights={
            c: (float(h / final) if final > 0 else 0.0)
            for c, h in zip(frame.columns, holdings, strict=True)
        },
    )


def backtest(
    returns: pd.DataFrame,
    weights: dict[str, float],
    policies: list[Policy],
    *,
    initial_capital: float,
    cost_bps: float,
    rf: float,
    periods_per_year: int,
) -> list[PolicyResult]:
    """Runs every policy on the target `weights` (fractions summing to 1, `cash` for cash) over the
    risky assets' historical `returns`."""
    frame = with_cash(returns, rf, periods_per_year)
    ids = [c for c in frame.columns if weights.get(c, 0.0) > 0]
    frame = frame[ids]
    target = np.array([weights[c] for c in ids])
    target = target / target.sum()
    return [
        run_policy(
            frame,
            target,
            p,
            initial_capital=initial_capital,
            cost=cost_bps / 10_000,
            rf=rf,
            periods_per_year=periods_per_year,
        )
        for p in policies
    ]


def curve_points(index: pd.DatetimeIndex, max_points: int = MAX_POINTS) -> tuple[list[int], date]:
    """Positions in the values array to return (0 = the start) and the start date, one period
    before the first return."""
    n = len(index) + 1
    stride = max(1, -(-n // max_points))
    picks = list(range(0, n, stride))
    if picks[-1] != n - 1:
        picks.append(n - 1)
    first = pd.Timestamp(index[0])
    step = pd.Timestamp(index[1]) - first if len(index) > 1 else pd.Timedelta(days=7)
    return picks, (first - step).date()
