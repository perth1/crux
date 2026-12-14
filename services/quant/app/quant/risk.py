"""Historical risk metrics of a fixed-weight portfolio (PLAN.md §6.6).

The portfolio is held at the given weights every period (rebalanced back each period), so its
return per period is the weighted sum of the assets' returns. Cash earns the risk-free rate with no
variance. Returns are simple returns per period; annual figures use `periods_per_year`.
"""

from collections.abc import Mapping
from dataclasses import dataclass
from datetime import date

import numpy as np
import pandas as pd

from app.quant.optimizer import CASH_ID

CONFIDENCE = 0.95
_TINY = 1e-4
"""Below 0.01% a year a volatility (or downside deviation) is noise; ratios over it are None."""


@dataclass(frozen=True)
class Drawdown:
    depth: float  # <= 0, e.g. -0.2345 for a 23.45% fall from the peak
    peak: date
    trough: date
    recovery: date | None  # first date back at the peak, None if not yet


@dataclass(frozen=True)
class AssetRisk:
    weight: float
    annual_return: float
    volatility: float
    marginal: float  # d(portfolio vol)/d(weight)
    contribution: float  # weight * marginal; these sum to the portfolio volatility
    share: float  # contribution / portfolio volatility; these sum to 1


@dataclass(frozen=True)
class RiskResult:
    annual_return: float
    volatility: float
    sharpe: float | None
    sortino: float | None
    drawdown: Drawdown
    var: float  # historical, one period, as a positive loss fraction
    cvar: float
    best_period: float
    worst_period: float
    assets: dict[str, AssetRisk]
    correlation_ids: list[str]
    correlation: list[list[float | None]]


def cash_return(rf: float, periods_per_year: int) -> float:
    """The per-period return that compounds to `rf` a year."""
    return float((1 + rf) ** (1 / periods_per_year) - 1)


def annualised_return(r: np.ndarray, periods_per_year: int) -> float:
    """Geometric (compound) annual growth of a return series, as PyPortfolioOpt's default."""
    growth = float(np.prod(1 + r))
    if growth <= 0:
        return -1.0
    return float(growth ** (periods_per_year / len(r)) - 1)


def with_cash(returns: pd.DataFrame, rf: float, periods_per_year: int) -> pd.DataFrame:
    """Returns plus a constant cash column."""
    out = returns.copy()
    out[CASH_ID] = cash_return(rf, periods_per_year)
    return out


def portfolio_returns(frame: pd.DataFrame, weights: Mapping[str, float]) -> pd.Series:
    w = np.array([weights.get(c, 0.0) for c in frame.columns])
    return pd.Series(frame.to_numpy() @ w, index=frame.index)


def max_drawdown(r: pd.Series) -> Drawdown:
    """Largest peak-to-trough fall of the growth of 1; the start of the series is a peak."""
    wealth = (1 + r).cumprod()
    start = pd.Timestamp(r.index[0]) - (pd.Timestamp(r.index[1]) - pd.Timestamp(r.index[0]))
    wealth = pd.concat([pd.Series([1.0], index=[start]), wealth])
    running_peak = wealth.cummax()
    dd = wealth / running_peak - 1
    trough_at = dd.idxmin()
    depth = float(dd.loc[trough_at])
    if depth >= 0:
        first = pd.Timestamp(wealth.index[0]).date()
        return Drawdown(depth=0.0, peak=first, trough=first, recovery=first)
    peak_value = float(running_peak.loc[trough_at])
    before = wealth.loc[:trough_at]
    peak_at = before[before >= peak_value].index[-1]
    after = wealth.loc[trough_at:]
    back = after[after >= peak_value]
    return Drawdown(
        depth=depth,
        peak=pd.Timestamp(peak_at).date(),
        trough=pd.Timestamp(trough_at).date(),
        recovery=pd.Timestamp(back.index[0]).date() if len(back) else None,
    )


def historical_var(r: np.ndarray, confidence: float = CONFIDENCE) -> tuple[float, float]:
    """(VaR, CVaR) of one period as positive loss fractions: the (1 - confidence) quantile of the
    returns and the mean of the returns at or below it."""
    q = float(np.quantile(r, 1 - confidence))
    tail = r[r <= q]
    return max(-q, 0.0), max(-float(tail.mean()), 0.0)


@dataclass(frozen=True)
class ReturnStats:
    annual_return: float
    volatility: float
    sharpe: float | None
    sortino: float | None
    drawdown: Drawdown


def return_stats(rp: pd.Series, *, rf: float, periods_per_year: int) -> ReturnStats:
    """CAGR, volatility, Sharpe, Sortino (downside vs. the risk-free rate) and max drawdown of a
    series of simple returns per period."""
    r = rp.to_numpy()
    ann = annualised_return(r, periods_per_year)
    vol = float(r.std(ddof=1) * np.sqrt(periods_per_year))
    rc = cash_return(rf, periods_per_year)
    downside = float(np.sqrt(np.mean(np.minimum(r - rc, 0.0) ** 2)) * np.sqrt(periods_per_year))
    return ReturnStats(
        annual_return=ann,
        volatility=vol,
        sharpe=(ann - rf) / vol if vol > _TINY else None,
        sortino=(ann - rf) / downside if downside > _TINY else None,
        drawdown=max_drawdown(rp),
    )


def risk_metrics(
    returns: pd.DataFrame,
    weights: Mapping[str, float],
    *,
    rf: float,
    periods_per_year: int,
) -> RiskResult:
    """Metrics of the portfolio `weights` (fractions summing to 1; key `cash` for cash) over the
    risky assets' `returns` (columns = asset ids)."""
    ppy = periods_per_year
    frame = with_cash(returns, rf, ppy)
    ids = [c for c in frame.columns if weights.get(c, 0.0) > 0 or c != CASH_ID]
    frame = frame[ids]
    rp = portfolio_returns(frame, weights)
    r = rp.to_numpy()
    stats = return_stats(rp, rf=rf, periods_per_year=ppy)
    var, cvar = historical_var(r)

    w = np.array([weights.get(c, 0.0) for c in ids])
    cov = np.cov(frame.to_numpy(), rowvar=False, ddof=1).reshape(len(ids), len(ids)) * ppy
    port_var = float(w @ cov @ w)
    sigma = float(np.sqrt(max(port_var, 0.0)))
    marginal = cov @ w / sigma if sigma > 1e-12 else np.zeros(len(ids))
    contribution = w * marginal

    assets = {
        c: AssetRisk(
            weight=float(w[k]),
            annual_return=annualised_return(frame[c].to_numpy(), ppy),
            volatility=float(np.sqrt(max(cov[k, k], 0.0))),
            marginal=float(marginal[k]),
            contribution=float(contribution[k]),
            share=float(contribution[k] / sigma) if sigma > 1e-12 else 0.0,
        )
        for k, c in enumerate(ids)
    }

    risky = list(returns.columns)
    corr = returns.corr().reindex(index=risky, columns=risky).to_numpy()
    matrix = [[None if np.isnan(x) else round(float(x), 6) for x in row] for row in corr]

    return RiskResult(
        annual_return=stats.annual_return,
        volatility=stats.volatility,
        sharpe=stats.sharpe,
        sortino=stats.sortino,
        drawdown=stats.drawdown,
        var=var,
        cvar=cvar,
        best_period=float(r.max()),
        worst_period=float(r.min()),
        assets=assets,
        correlation_ids=risky,
        correlation=matrix,
    )
