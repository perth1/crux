"""Rebalancing backtest endpoint (PLAN.md §6.3): /v1/backtest."""

from datetime import date
from typing import Annotated, Literal, Self

import pandas as pd
from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field, model_validator

from app.api.deps import get_market_data
from app.api.risk import Drawdown, PortfolioIn, load_portfolio
from app.core.security import require_internal_key
from app.quant.backtest import CalendarFrequency, Policy, backtest, curve_points
from app.quant.prep import Frequency
from app.quant.repository import MarketData

router = APIRouter(prefix="/v1", tags=["backtest"], dependencies=[Depends(require_internal_key)])


class PolicyIn(BaseModel):
    kind: Literal["none", "calendar", "threshold"]
    frequency: CalendarFrequency | None = None
    band: float | None = Field(default=None, gt=0, le=0.5, description="absolute weight drift")

    @model_validator(mode="after")
    def _check(self) -> Self:
        if self.kind == "calendar" and self.frequency is None:
            raise ValueError("calendar needs a frequency")
        if self.kind == "threshold" and self.band is None:
            raise ValueError("threshold needs a band")
        return self

    def to_policy(self) -> Policy:
        return Policy(
            kind=self.kind,
            frequency=self.frequency if self.kind == "calendar" else None,
            band=self.band if self.kind == "threshold" else None,
        )


class BacktestIn(PortfolioIn):
    frequency: Frequency = "weekly"
    initial_capital: float = Field(gt=0, le=1e12, description="THB")
    cost_bps: float = Field(default=10, ge=0, le=200)
    policies: list[PolicyIn] = Field(min_length=1, max_length=6)

    @model_validator(mode="after")
    def _unique(self) -> Self:
        keys = [p.to_policy().key for p in self.policies]
        if len(set(keys)) != len(keys):
            raise ValueError("duplicate policy")
        return self


class PolicyOut(BaseModel):
    key: str
    kind: Literal["none", "calendar", "threshold"]
    frequency: CalendarFrequency | None
    band: float | None
    final_value: float
    total_return: float
    cagr: float
    volatility: float
    sharpe: float | None
    sortino: float | None
    max_drawdown: Drawdown
    rebalances: int
    turnover: float
    annual_turnover: float
    total_cost: float
    final_weights: dict[str, float]
    values: list[float]


class BacktestOut(BaseModel):
    data_as_of: date
    start: date
    frequency: Frequency
    observations: int
    weights: dict[str, float]
    excluded: dict[str, str]
    warnings: list[str]
    initial_capital: float
    cost_bps: float
    dates: list[date]
    policies: list[PolicyOut]


@router.post("/backtest", response_model=BacktestOut)
def run_backtest(
    body: BacktestIn, md: Annotated[MarketData, Depends(get_market_data)]
) -> BacktestOut:
    """Equity curve, return, risk, rebalance count, turnover and cost of each policy for the same
    target weights over the same history."""
    prep, weights, warnings = load_portfolio(body, md, body.frequency)
    results = backtest(
        prep.returns,
        weights,
        [p.to_policy() for p in body.policies],
        initial_capital=body.initial_capital,
        cost_bps=body.cost_bps,
        rf=body.risk_free_rate,
        periods_per_year=prep.periods_per_year,
    )
    index = pd.DatetimeIndex(prep.returns.index)
    picks, start = curve_points(index)
    dates = [start, *(d.date() for d in index)]
    years = len(index) / prep.periods_per_year
    return BacktestOut.model_validate(
        {
            "data_as_of": prep.data_as_of,
            "start": start,
            "frequency": prep.frequency,
            "observations": len(index),
            "weights": {i: round(w, 8) for i, w in weights.items()},
            "excluded": prep.excluded,
            "warnings": warnings,
            "initial_capital": body.initial_capital,
            "cost_bps": body.cost_bps,
            "dates": [dates[i] for i in picks],
            "policies": [
                {
                    "key": r.policy.key,
                    "kind": r.policy.kind,
                    "frequency": r.policy.frequency,
                    "band": r.policy.band,
                    "final_value": r.final_value,
                    "total_return": r.final_value / body.initial_capital - 1,
                    "cagr": r.stats.annual_return,
                    "volatility": r.stats.volatility,
                    "sharpe": r.stats.sharpe,
                    "sortino": r.stats.sortino,
                    "max_drawdown": r.stats.drawdown.__dict__,
                    "rebalances": r.rebalances,
                    "turnover": r.turnover,
                    "annual_turnover": r.turnover / years if years > 0 else 0.0,
                    "total_cost": r.total_cost,
                    "final_weights": {i: round(w, 8) for i, w in r.final_weights.items()},
                    "values": [float(r.values[i]) for i in picks],
                }
                for r in results
            ],
        }
    )
