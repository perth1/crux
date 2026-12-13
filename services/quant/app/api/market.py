"""Shared request pieces of the quant endpoints: the asset list and loading prepared returns."""

from datetime import date, timedelta
from typing import Literal

import pandas as pd
from pydantic import BaseModel, Field

from app.core.errors import ApiError
from app.quant.optimizer import CASH_ID
from app.quant.prep import Frequency, InsufficientData, Prepared, SeriesIn, prepare
from app.quant.repository import AssetMeta, MarketData

AssetClass = Literal["th_equity", "us_equity", "bond", "gold", "crypto", "cash"]
MAX_ASSETS = 30  # PLAN.md §10
_UUID = r"^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$"
ASSET_ID_PATTERN = rf"({_UUID})|^{CASH_ID}$"


class AssetIn(BaseModel):
    asset_id: str = Field(pattern=ASSET_ID_PATTERN)
    asset_class: AssetClass


def load_returns(
    md: MarketData, ids: list[str], *, frequency: Frequency, lookback_years: int
) -> tuple[Prepared, dict[str, AssetMeta]]:
    """THB returns of the (non-cash) assets on one calendar, or a 422 the web can explain."""
    if not ids:
        raise ApiError(422, "INSUFFICIENT_DATA", "at least one non-cash asset is required")
    metas = {m.id: m for m in md.assets(ids)}
    missing = [i for i in ids if i not in metas]
    if missing:
        raise ApiError(422, "UNKNOWN_ASSET", f"unknown asset_id: {missing[0]}")

    start = date.today() - timedelta(days=366 * lookback_years + 31)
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
        prep = prepare(series, usdthb, frequency=frequency, lookback_years=lookback_years)
    except InsufficientData as exc:
        raise ApiError(422, "INSUFFICIENT_DATA", str(exc)) from exc
    return prep, metas
