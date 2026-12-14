from datetime import date, timedelta

import numpy as np
import pandas as pd
import pytest

from app.quant.prep import InsufficientData, SeriesIn, prepare, to_thb

END = date(2026, 12, 11)  # a Friday


def daily(
    start: date, end: date = END, *, weekends: bool = False, base: float = 100.0
) -> pd.Series:
    days = pd.date_range(start, end, freq="D" if weekends else "B")
    steps = np.random.default_rng(len(days)).normal(0.0003, 0.01, len(days))
    return pd.Series(base * np.cumprod(1 + steps), index=days)


def years_ago(n: int) -> date:
    return END.replace(year=END.year - n)


def fx(start: date = date(2015, 1, 1), rate: float = 33.0) -> pd.Series:
    return pd.Series(rate, index=pd.date_range(start, END, freq="B"))


def test_to_thb_carries_the_last_rate_forward() -> None:
    usd = SeriesIn(
        "a",
        "AAPL",
        "USD",
        pd.Series([10.0, 11.0], index=pd.to_datetime(["2026-12-05", "2026-12-07"])),
    )
    rates = pd.Series([30.0, 31.0], index=pd.to_datetime(["2026-12-04", "2026-12-06"]))
    assert to_thb(usd, rates).tolist() == [300.0, 341.0]


def test_thb_assets_are_untouched() -> None:
    thb = SeriesIn("p", "PTT", "THB", pd.Series([35.5], index=pd.to_datetime(["2026-12-11"])))
    assert to_thb(thb, fx()).tolist() == [35.5]


def test_weekly_returns_align_crypto_and_stock_calendars() -> None:
    series = [
        SeriesIn("ptt", "PTT", "THB", daily(years_ago(6))),
        SeriesIn("btc", "BTC", "USD", daily(years_ago(6), weekends=True, base=30000)),
    ]
    prep = prepare(series, fx(), frequency="weekly", lookback_years=5)
    assert list(prep.returns.columns) == ["ptt", "btc"]
    assert (pd.DatetimeIndex(prep.returns.index).day_of_week == 4).all()  # every row is a Friday
    assert 255 <= len(prep.returns) <= 262
    assert not prep.returns.isna().any().any()
    assert prep.data_as_of == END
    assert prep.periods_per_year == 52


def test_daily_uses_only_dates_every_asset_traded() -> None:
    stock = daily(years_ago(4))
    stock = stock.drop(stock.index[::7])  # holidays the crypto series does not have
    series = [
        SeriesIn("s", "S", "THB", stock),
        SeriesIn("c", "C", "THB", daily(years_ago(4), weekends=True)),
    ]
    prep = prepare(series, fx(), frequency="daily", lookback_years=3)
    assert set(prep.returns.index).issubset(set(stock.index))
    assert pd.DatetimeIndex(prep.returns.index).day_of_week.max() <= 4


def test_short_and_stale_histories_are_left_out_with_a_warning() -> None:
    series = [
        SeriesIn("old", "OLD", "THB", daily(years_ago(6))),
        SeriesIn("new", "NEW", "THB", daily(years_ago(2))),
        SeriesIn("gone", "GONE", "THB", daily(years_ago(6), END - timedelta(days=90))),
    ]
    prep = prepare(series, fx(), lookback_years=5)
    assert list(prep.returns.columns) == ["old"]
    assert set(prep.excluded) == {"new", "gone"}
    assert any(w.startswith("NEW: less than 3 years of data") for w in prep.warnings)
    assert any(w.startswith("GONE: no recent price") for w in prep.warnings)


def test_common_window_starts_with_the_youngest_asset() -> None:
    series = [
        SeriesIn("a", "A", "THB", daily(years_ago(10))),
        SeriesIn("b", "B", "THB", daily(years_ago(4))),
    ]
    prep = prepare(series, fx(), lookback_years=10)
    assert prep.start >= years_ago(4)
    assert any("Using the period all assets have prices for" in w for w in prep.warnings)


def test_nothing_usable_raises() -> None:
    with pytest.raises(InsufficientData):
        prepare([SeriesIn("n", "N", "THB", daily(years_ago(1)))], fx())
    with pytest.raises(InsufficientData):
        prepare([], fx())
