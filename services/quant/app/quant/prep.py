"""Data preparation shared by every quant tool (PLAN.md §6.1).

Prices arrive in each asset's own currency; everything is converted to THB, put on one calendar
and turned into simple returns. Weekly (W-FRI, default) sidesteps the different trading calendars
of SET, US markets and 7-day crypto; daily uses only the dates on which every asset traded.
"""

from collections.abc import Mapping
from dataclasses import dataclass, field
from datetime import date, timedelta
from typing import Literal

import pandas as pd

Frequency = Literal["weekly", "daily"]
PERIODS_PER_YEAR: dict[Frequency, int] = {"weekly": 52, "daily": 252}

MIN_HISTORY_YEARS = 3
"""Assets with less history than this (or than the lookback, if shorter) are left out."""
STALE_AFTER_DAYS = 30
"""An asset whose last price is older than this, relative to the newest one, is left out."""
MIN_OBSERVATIONS = {"weekly": 52, "daily": 250}


@dataclass(frozen=True)
class SeriesIn:
    asset_id: str
    label: str
    currency: Literal["THB", "USD"]
    prices: pd.Series  # adj_close indexed by date, native currency


@dataclass
class Prepared:
    returns: pd.DataFrame  # columns = asset ids, simple returns per period, no NaN
    frequency: Frequency
    data_as_of: date
    start: date
    excluded: dict[str, str] = field(default_factory=dict)  # asset id -> reason
    warnings: list[str] = field(default_factory=list)

    @property
    def periods_per_year(self) -> int:
        return PERIODS_PER_YEAR[self.frequency]


class InsufficientData(Exception):
    pass


def _years_before(d: date, years: int) -> date:
    try:
        return d.replace(year=d.year - years)
    except ValueError:  # 29 Feb
        return d.replace(year=d.year - years, day=28)


def to_thb(series: SeriesIn, usdthb: pd.Series) -> pd.Series:
    """Native prices → THB, using the latest USDTHB on or before each price date."""
    s = series.prices.sort_index().astype(float)
    if series.currency == "THB":
        return s
    fx = usdthb.sort_index().astype(float)
    rate = fx.reindex(fx.index.union(s.index)).ffill().reindex(s.index)
    return (s * rate).dropna()


def prepare(
    series: list[SeriesIn],
    usdthb: pd.Series,
    *,
    frequency: Frequency = "weekly",
    lookback_years: int = 5,
) -> Prepared:
    if not series:
        raise InsufficientData("no priced assets")
    thb = {s.asset_id: to_thb(s, usdthb) for s in series}
    labels = {s.asset_id: s.label for s in series}
    nonempty = {k: v for k, v in thb.items() if not v.empty}
    excluded: dict[str, str] = {k: "no price history" for k in thb if k not in nonempty}
    warnings = [f"{labels[k]}: no price data" for k in excluded]
    if not nonempty:
        raise InsufficientData("no priced assets")

    end = max(v.index.max() for v in nonempty.values())
    end_d = pd.Timestamp(end).date()
    min_years = min(MIN_HISTORY_YEARS, lookback_years)
    # A week of slack: a series that starts on the first trading day after the cut-off still counts.
    history_cutoff = _years_before(end_d, min_years) + timedelta(days=7)
    stale_cutoff = end_d - timedelta(days=STALE_AFTER_DAYS)

    kept: dict[str, pd.Series] = {}
    for k, v in nonempty.items():
        first, last = pd.Timestamp(v.index.min()).date(), pd.Timestamp(v.index.max()).date()
        if first > history_cutoff:
            excluded[k] = f"history shorter than {min_years} years"
            warnings.append(
                f"{labels[k]}: less than {min_years} years of data (starts {first.isoformat()})"
            )
        elif last < stale_cutoff:
            excluded[k] = "no recent prices"
            warnings.append(f"{labels[k]}: no recent price (last {last.isoformat()})")
        else:
            kept[k] = v
    if not kept:
        raise InsufficientData("no asset has enough history")

    window_start = pd.Timestamp(_years_before(end_d, lookback_years))
    frame = pd.concat(kept, axis=1, sort=True)
    frame.index = pd.DatetimeIndex(frame.index)

    if frequency == "weekly":
        # Carry each price forward over holidays, then sample every Friday.
        sampled = frame.ffill().resample("W-FRI").last()
        sampled = sampled[sampled.index >= window_start - pd.Timedelta(days=7)]
        returns = sampled.pct_change(fill_method=None).iloc[1:]
    else:
        common = frame.dropna(how="any")
        common = common[common.index >= window_start]
        returns = common.pct_change(fill_method=None).iloc[1:]

    returns = returns.dropna(how="any")
    if len(returns) < MIN_OBSERVATIONS[frequency]:
        raise InsufficientData(
            f"only {len(returns)} {frequency} returns in common; need {MIN_OBSERVATIONS[frequency]}"
        )
    first_common = pd.Timestamp(returns.index.min()).date()
    if first_common > window_start.date() + timedelta(days=14):
        warnings.append(
            f"Using the period all assets have prices for, from {first_common.isoformat()}"
        )

    return Prepared(
        returns=returns[list(kept)],
        frequency=frequency,
        data_as_of=end_d,
        start=first_common,
        excluded=excluded,
        warnings=warnings,
    )


def series_from_rows(rows: Mapping[str, list[tuple[date, float]]]) -> dict[str, pd.Series]:
    return {
        k: pd.Series([p for _, p in v], index=pd.DatetimeIndex([d for d, _ in v]), dtype=float)
        for k, v in rows.items()
    }
