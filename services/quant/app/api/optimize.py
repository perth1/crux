"""Optimizer endpoints (PLAN.md §6.2, §6.7): /v1/optimize and /v1/frontier."""

from datetime import date, timedelta
from typing import Annotated, Literal, Self

import pandas as pd
from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field, model_validator

from app.api.deps import get_market_data
from app.core.errors import ApiError
from app.core.security import require_internal_key
from app.quant.optimizer import (
    CASH_ID,
    Constraints,
    Objective,
    OptimizeError,
    Result,
    ReturnsModel,
    RiskModel,
    optimize,
)
from app.quant.prep import Frequency, InsufficientData, SeriesIn, prepare
from app.quant.repository import MarketData

router = APIRouter(prefix="/v1", tags=["optimizer"], dependencies=[Depends(require_internal_key)])

AssetClass = Literal["th_equity", "us_equity", "bond", "gold", "crypto", "cash"]
MAX_ASSETS = 30  # PLAN.md §10
_UUID = r"^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$"
_ASSET_ID = rf"({_UUID})|^{CASH_ID}$"

Weight = Annotated[float, Field(ge=0, le=1)]


class AssetIn(BaseModel):
    asset_id: str = Field(pattern=_ASSET_ID)
    asset_class: AssetClass


class FrontierIn(BaseModel):
    assets: list[AssetIn] = Field(min_length=1, max_length=MAX_ASSETS)
    current_weights: dict[str, Weight] = Field(default_factory=dict)
    returns_model: ReturnsModel = "mean_historical"
    risk_model: RiskModel = "ledoit_wolf"
    frequency: Frequency = "weekly"
    lookback_years: Literal[3, 5, 10] = 5
    risk_free_rate: float = Field(default=0.02, ge=0, le=0.2)
    bounds: dict[str, tuple[Weight, Weight]] = Field(default_factory=dict)
    class_bounds: dict[AssetClass, tuple[Weight, Weight]] = Field(default_factory=dict)

    @model_validator(mode="after")
    def _check(self) -> Self:
        ids = [a.asset_id for a in self.assets]
        if len(set(ids)) != len(ids):
            raise ValueError("duplicate asset_id")
        unknown = (set(self.bounds) | set(self.current_weights)) - set(ids)
        if unknown:
            raise ValueError(f"bounds/current_weights for assets not listed: {sorted(unknown)[:3]}")
        for lo, hi in [*self.bounds.values(), *self.class_bounds.values()]:
            if lo > hi:
                raise ValueError("a lower bound is above its upper bound")
        return self


class OptimizeIn(FrontierIn):
    objective: Objective = "max_sharpe"
    target: float | None = Field(default=None, ge=0, le=5, description="volatility or return")
    l2_gamma: float = Field(default=0.0, ge=0, le=2)

    @model_validator(mode="after")
    def _target(self) -> Self:
        if self.objective in ("efficient_risk", "efficient_return") and self.target is None:
            raise ValueError(f"target is required for {self.objective}")
        return self


class Performance(BaseModel):
    exp_return: float
    volatility: float
    sharpe: float | None


class FrontierPoint(BaseModel):
    vol: float
    ret: float


class AssetStats(BaseModel):
    exp_return: float
    volatility: float


class FrontierOut(BaseModel):
    data_as_of: date
    start: date
    frequency: Frequency
    observations: int
    frontier: list[FrontierPoint]
    current: Performance | None
    assets: dict[str, AssetStats]
    excluded: dict[str, str]
    warnings: list[str]


class OptimizeOut(FrontierOut):
    weights: dict[str, float]
    performance: Performance


def _perf(p: tuple[float, float, float | None]) -> Performance:
    return Performance(exp_return=p[0], volatility=p[1], sharpe=p[2])


def _run(
    body: FrontierIn, md: MarketData, *, objective: OptimizeIn | None
) -> tuple[Result, dict[str, object]]:
    ids = [a.asset_id for a in body.assets if a.asset_id != CASH_ID]
    include_cash = len(ids) < len(body.assets)
    if not ids:
        raise ApiError(422, "INSUFFICIENT_DATA", "at least one non-cash asset is required")

    metas = {m.id: m for m in md.assets(ids)}
    missing = [i for i in ids if i not in metas]
    if missing:
        raise ApiError(422, "UNKNOWN_ASSET", f"unknown asset_id: {missing[0]}")

    start = date.today() - timedelta(days=366 * body.lookback_years + 31)
    prices = md.prices(ids, start)
    fx_rows = md.fx(start)
    usdthb = pd.Series(
        [r for _, r in fx_rows], index=pd.DatetimeIndex([d for d, _ in fx_rows]), dtype=float
    )
    series = [
        SeriesIn(
            asset_id=i,
            label=metas[i].display_symbol,
            currency=metas[i].currency,
            prices=pd.Series(
                [p for _, p in prices[i]],
                index=pd.DatetimeIndex([d for d, _ in prices[i]]),
                dtype=float,
            ),
        )
        for i in ids
    ]
    try:
        prep = prepare(series, usdthb, frequency=body.frequency, lookback_years=body.lookback_years)
    except InsufficientData as exc:
        raise ApiError(422, "INSUFFICIENT_DATA", str(exc)) from exc

    kept = [*prep.returns.columns, *([CASH_ID] if include_cash else [])]
    classes = {a.asset_id: a.asset_class for a in body.assets}
    constraints = Constraints(
        asset_class={i: classes[i] for i in kept},
        bounds={i: b for i, b in body.bounds.items() if i in kept},
        class_bounds={str(k): v for k, v in body.class_bounds.items()},
    )
    try:
        result = optimize(
            prep.returns,
            periods_per_year=prep.periods_per_year,
            constraints=constraints,
            objective=objective.objective if objective else "min_volatility",
            rf=body.risk_free_rate,
            returns_model=body.returns_model,
            risk_model=body.risk_model,
            include_cash=include_cash,
            target=objective.target if objective else None,
            l2_gamma=objective.l2_gamma if objective else 0.0,
            current_weights={i: w for i, w in body.current_weights.items() if i in kept},
            with_weights=objective is not None,
        )
    except OptimizeError as exc:
        raise ApiError(422, exc.code, exc.message) from exc

    meta: dict[str, object] = {
        "data_as_of": prep.data_as_of,
        "start": prep.start,
        "frequency": prep.frequency,
        "observations": len(prep.returns),
        "frontier": [FrontierPoint(vol=v, ret=r) for v, r in result.frontier],
        "current": _perf(result.current) if result.current else None,
        "assets": {
            i: AssetStats(exp_return=r, volatility=v) for i, (r, v) in result.assets.items()
        },
        "excluded": prep.excluded,
        "warnings": [*prep.warnings, *result.warnings],
    }
    return result, meta


@router.post("/optimize", response_model=OptimizeOut)
def optimize_portfolio(
    body: OptimizeIn, md: Annotated[MarketData, Depends(get_market_data)]
) -> OptimizeOut:
    """Weights for one objective under the constraints, plus the frontier and the current point."""
    result, meta = _run(body, md, objective=body)
    return OptimizeOut.model_validate(
        {
            **meta,
            "weights": {i: round(w, 8) for i, w in result.weights.items()},
            "performance": _perf(result.performance),
        }
    )


@router.post("/frontier", response_model=FrontierOut)
def efficient_frontier(
    body: FrontierIn, md: Annotated[MarketData, Depends(get_market_data)]
) -> FrontierOut:
    """The constrained efficient frontier, each asset's own point and the current portfolio."""
    _, meta = _run(body, md, objective=None)
    return FrontierOut.model_validate(meta)
