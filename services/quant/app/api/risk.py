"""Risk endpoints (PLAN.md §6.4, §6.6): /v1/risk and /v1/montecarlo.

Both take the portfolio as it is held (weights by asset, `cash` for cash) and look at it through
its history in THB. Assets without enough history are left out and the rest re-weighted to 100%.
"""

from datetime import date
from typing import Annotated, Literal, Self

import pandas as pd
from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field, model_validator

from app.api.deps import get_market_data
from app.api.market import MAX_ASSETS, AssetIn, load_returns
from app.core.errors import ApiError
from app.core.security import require_internal_key
from app.quant.garch import fit_garch
from app.quant.montecarlo import (
    PERCENTILES,
    Method,
    histogram,
    simulate,
    summarise,
)
from app.quant.optimizer import CASH_ID
from app.quant.prep import Frequency, Prepared
from app.quant.repository import MarketData
from app.quant.risk import portfolio_returns, risk_metrics, with_cash

router = APIRouter(prefix="/v1", tags=["risk"], dependencies=[Depends(require_internal_key)])

Weight = Annotated[float, Field(ge=0, le=1)]
REWEIGHTED = "Weights cover only the assets with enough history (rescaled to 100%)"


class PortfolioIn(BaseModel):
    assets: list[AssetIn] = Field(min_length=1, max_length=MAX_ASSETS)
    weights: dict[str, Weight]
    lookback_years: Literal[3, 5, 10] = 5
    risk_free_rate: float = Field(default=0.02, ge=0, le=0.2)

    @model_validator(mode="after")
    def _check(self) -> Self:
        ids = [a.asset_id for a in self.assets]
        if len(set(ids)) != len(ids):
            raise ValueError("duplicate asset_id")
        unknown = set(self.weights) - set(ids)
        if unknown:
            raise ValueError(f"weights for assets not listed: {sorted(unknown)[:3]}")
        if sum(self.weights.values()) <= 0:
            raise ValueError("weights must not all be zero")
        return self


class RiskIn(PortfolioIn):
    frequency: Frequency = "weekly"


class MonteCarloIn(PortfolioIn):
    initial_value: float = Field(gt=0, le=1e12, description="THB")
    monthly_contribution: float = Field(default=0, ge=0, le=1e10, description="THB")
    horizon_years: int = Field(default=1, ge=1, le=20)
    n_paths: int = Field(default=10_000, ge=1_000, le=10_000)
    method: Method = "gbm_correlated"
    seed: int | None = Field(default=None, ge=0, lt=2**32)


class Drawdown(BaseModel):
    depth: float
    peak: date
    trough: date
    recovery: date | None


class Metrics(BaseModel):
    annual_return: float
    volatility: float
    sharpe: float | None
    sortino: float | None
    max_drawdown: Drawdown
    var95: float
    cvar95: float
    best_period: float
    worst_period: float


class AssetRiskOut(BaseModel):
    weight: float
    annual_return: float
    volatility: float
    marginal: float
    contribution: float
    share: float


class Correlation(BaseModel):
    ids: list[str]
    matrix: list[list[float | None]]


class DataInfo(BaseModel):
    data_as_of: date
    start: date
    frequency: Frequency
    observations: int
    weights: dict[str, float]
    excluded: dict[str, str]
    warnings: list[str]


class GarchPoint(BaseModel):
    date: date
    vol: float


class GarchHorizon(BaseModel):
    days: int
    vol: float


class GarchOut(BaseModel):
    """GARCH(1,1) on the portfolio's daily returns; volatilities annualised."""

    omega: float
    alpha: float
    beta: float
    persistence: float
    half_life_days: float | None
    long_run_vol: float
    current_vol: float
    sample_vol: float
    horizons: list[GarchHorizon]
    path: list[float]
    """Expected volatility of each of the next 252 trading days."""
    history: list[GarchPoint]
    """Fitted volatility over the last year."""
    observations: int


class RiskOut(DataInfo):
    metrics: Metrics
    assets: dict[str, AssetRiskOut]
    correlation: Correlation
    garch: GarchOut | None = None
    garch_note: str | None = None


class FanPoint(BaseModel):
    step: int
    years: float
    invested: float
    p5: float
    p25: float
    p50: float
    p75: float
    p95: float


class Histogram(BaseModel):
    edges: list[float]
    counts: list[int]


class SimStats(BaseModel):
    invested: float
    mean: float
    median: float
    p5: float
    p95: float
    var95: float
    cvar95: float
    prob_loss: float


class MonteCarloOut(DataInfo):
    method: Method
    seed: int
    n_paths: int
    horizon_years: int
    periods_per_year: int
    fan: list[FanPoint]
    histogram: Histogram
    stats: SimStats


def _weights(body: PortfolioIn, prep: Prepared) -> tuple[dict[str, float], list[str]]:
    """The held weights over what can be measured (assets with history, plus cash), summing to 1."""
    kept = set(prep.returns.columns) | {CASH_ID}
    used = {i: w for i, w in body.weights.items() if i in kept and w > 0}
    total = sum(used.values())
    if total <= 0:
        raise ApiError(
            422, "INSUFFICIENT_DATA", "no weight is left on assets with enough price history"
        )
    notes = [REWEIGHTED] if abs(total - sum(body.weights.values())) > 1e-6 else []
    return {i: w / total for i, w in used.items()}, notes


def load_portfolio(
    body: PortfolioIn, md: MarketData, frequency: Frequency
) -> tuple[Prepared, dict[str, float], list[str]]:
    ids = [a.asset_id for a in body.assets if a.asset_id != CASH_ID]
    # Assets held at 0% still count: they are part of the correlation matrix.
    prep, _ = load_returns(md, ids, frequency=frequency, lookback_years=body.lookback_years)
    weights, notes = _weights(body, prep)
    return prep, weights, [*prep.warnings, *notes]


def _info(prep: Prepared, weights: dict[str, float], warnings: list[str]) -> dict[str, object]:
    return {
        "data_as_of": prep.data_as_of,
        "start": prep.start,
        "frequency": prep.frequency,
        "observations": len(prep.returns),
        "weights": {i: round(w, 8) for i, w in weights.items()},
        "excluded": prep.excluded,
        "warnings": warnings,
    }


@router.post("/risk", response_model=RiskOut)
def portfolio_risk(body: RiskIn, md: Annotated[MarketData, Depends(get_market_data)]) -> RiskOut:
    """Historical return, volatility, Sharpe, Sortino, drawdown, VaR/CVaR, correlation and each
    asset's share of the portfolio's volatility."""
    prep, weights, warnings = load_portfolio(body, md, body.frequency)
    r = risk_metrics(
        prep.returns, weights, rf=body.risk_free_rate, periods_per_year=prep.periods_per_year
    )
    return RiskOut.model_validate(
        {
            **_info(prep, weights, warnings),
            "metrics": {
                "annual_return": r.annual_return,
                "volatility": r.volatility,
                "sharpe": r.sharpe,
                "sortino": r.sortino,
                "max_drawdown": r.drawdown.__dict__,
                "var95": r.var,
                "cvar95": r.cvar,
                "best_period": r.best_period,
                "worst_period": r.worst_period,
            },
            "assets": {i: a.__dict__ for i, a in r.assets.items()},
            "correlation": {"ids": r.correlation_ids, "matrix": r.correlation},
            **_garch(body, md, prep, weights),
        }
    )


GARCH_HISTORY_DAYS = 252


def _garch(
    body: RiskIn, md: MarketData, prep: Prepared, weights: dict[str, float]
) -> dict[str, object]:
    """GARCH needs daily returns whatever frequency the rest of the report uses."""
    try:
        if prep.frequency != "daily":
            prep, weights, _ = load_portfolio(body, md, "daily")
        frame = with_cash(prep.returns, body.risk_free_rate, prep.periods_per_year)
        rp = portfolio_returns(frame[[c for c in frame.columns if c in weights]], weights)
        g = fit_garch(rp.to_numpy())
    except (ApiError, ValueError) as exc:
        return {"garch": None, "garch_note": f"GARCH forecast unavailable: {exc}"}
    dates = [pd.Timestamp(d).date() for d in rp.index]
    tail = slice(-GARCH_HISTORY_DAYS, None)
    return {
        "garch": {
            **{k: getattr(g, k) for k in ("omega", "alpha", "beta", "persistence")},
            "half_life_days": g.half_life_days,
            "long_run_vol": g.long_run_vol,
            "current_vol": g.current_vol,
            "sample_vol": g.sample_vol,
            "horizons": [{"days": h, "vol": v} for h, v in g.horizons],
            "path": [round(v, 6) for v in g.path],
            "history": [
                {"date": d, "vol": round(v, 6)}
                for d, v in zip(dates[tail], g.history[tail], strict=True)
            ],
            "observations": g.observations,
        },
        "garch_note": None,
    }


@router.post("/montecarlo", response_model=MonteCarloOut)
def monte_carlo(
    body: MonteCarloIn, md: Annotated[MarketData, Depends(get_market_data)]
) -> MonteCarloOut:
    """Percentile bands of the portfolio value over time, the spread of final values and the
    chance and size of a loss at the horizon. Always weekly (PLAN.md §6.4)."""
    prep, weights, warnings = load_portfolio(body, md, "weekly")
    sim = simulate(
        prep.returns,
        weights,
        rf=body.risk_free_rate,
        periods_per_year=prep.periods_per_year,
        initial_value=body.initial_value,
        monthly_contribution=body.monthly_contribution,
        horizon_years=body.horizon_years,
        n_paths=body.n_paths,
        method=body.method,
        seed=body.seed,
    )
    s = summarise(sim)
    edges, counts = histogram(sim.final)
    ppy = prep.periods_per_year
    fan = [
        {
            "step": step,
            "years": round(step / ppy, 4),
            "invested": sim.invested[k],
            **{f"p{p}": float(sim.percentiles[k, j]) for j, p in enumerate(PERCENTILES)},
        }
        for k, step in enumerate(sim.point_steps)
    ]
    return MonteCarloOut.model_validate(
        {
            **_info(prep, weights, warnings),
            "method": body.method,
            "seed": sim.seed,
            "n_paths": body.n_paths,
            "horizon_years": body.horizon_years,
            "periods_per_year": ppy,
            "fan": fan,
            "histogram": {"edges": edges, "counts": counts},
            "stats": {
                "invested": sim.invested_total,
                "mean": s.mean,
                "median": s.median,
                "p5": s.p5,
                "p95": s.p95,
                "var95": s.var,
                "cvar95": s.cvar,
                "prob_loss": s.prob_loss,
            },
        }
    )
