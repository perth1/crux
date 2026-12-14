"""yfinance implementation of PriceProvider.

yfinance is an unofficial API (PLAN.md §15): every call retries with backoff, downloads are batched,
and prices are read with `rounding=True` so 38.29999923706055 arrives as 38.3.
"""

import math
import time
from collections.abc import Callable, Sequence
from datetime import date
from decimal import Decimal
from fractions import Fraction
from functools import partial
from typing import Any

import yfinance as yf  # type: ignore[import-untyped]

from app.data.models import PriceBar, Quote
from app.data.provider import ProviderError
from app.data.ttl_cache import TTLCache

BATCH_SIZE = 25
MAX_SPLIT_DENOMINATOR = 1000
"""Yahoo sends a split as a float (1-for-3 is 0.333333): read it back as the nearest fraction."""


def to_decimal(value: object) -> Decimal | None:
    """A provider float as an exact Decimal, or None for NaN, zero or negative values."""
    if not isinstance(value, int | float) or isinstance(value, bool):
        return None
    if math.isnan(value) or value <= 0:
        return None
    return Decimal(repr(float(value)))


def to_split(value: object) -> tuple[int, int] | None:
    """A provider split ratio as (new shares, old shares), or None for no split (0, 1 or NaN)."""
    ratio = to_decimal(value)
    if ratio is None:
        return None
    frac = Fraction(ratio).limit_denominator(MAX_SPLIT_DENOMINATOR)
    if frac.numerator <= 0 or frac == 1:
        return None
    return frac.numerator, frac.denominator


def _bars(frame: Any, symbol: str) -> list[PriceBar]:
    try:
        sub = frame[symbol]
    except KeyError:
        return []
    if not {"Close", "Adj Close"} <= set(sub.columns):
        return []
    has_dividends = "Dividends" in sub.columns
    has_splits = "Stock Splits" in sub.columns
    bars: list[PriceBar] = []
    for index, row in sub.iterrows():
        close = to_decimal(row["Close"])
        adj = to_decimal(row["Adj Close"])
        if close is None:
            continue
        dividend = to_decimal(row["Dividends"]) if has_dividends else None
        split = to_split(row["Stock Splits"]) if has_splits else None
        bars.append(
            PriceBar(
                date=index.date(),
                close=close,
                adj_close=adj or close,
                dividend=dividend,
                split=split,
            )
        )
    bars.sort(key=lambda b: b.date)
    return bars


def _frame_empty(frame: Any) -> bool:
    return frame is None or bool(frame.empty)


_SEARCH_CACHE: TTLCache[tuple[str, int], list[Quote]] = TTLCache(
    ttl_seconds=6 * 3600, max_entries=1024
)


def _yahoo_search(query: str, limit: int) -> list[dict[str, Any]]:
    """Yahoo search quotes; raises when Yahoo did not really answer, so nothing caches a miss.

    yfinance turns a non-JSON reply (HTTP 429 "Too Many Requests", common from cloud IPs) into an
    empty result, and keeps that raw reply in a process-wide lru_cache, so a retry would read it
    again. A real reply always has a "quotes" key, even when nothing matches.
    """
    found = yf.Search(query, max_results=limit, news_count=0, lists_count=0)
    if "quotes" not in found.response:
        yf.data.YfData.cache_get.cache_clear()
        raise ProviderError("Yahoo search returned no data (rate limited?)")
    quotes: list[dict[str, Any]] = found.quotes
    return quotes


class YFinanceProvider:
    source = "yfinance"

    def __init__(
        self,
        retries: int = 3,
        backoff_seconds: float = 2.0,
        sleep: Callable[[float], None] = time.sleep,
    ) -> None:
        self._retries = retries
        self._backoff = backoff_seconds
        self._sleep = sleep

    def _call[T](self, fn: Callable[[], T], is_empty: Callable[[T], bool]) -> T:
        last_error: Exception | None = None
        for attempt in range(self._retries):
            try:
                result = fn()
                if not is_empty(result):
                    return result
            except Exception as exc:  # yfinance raises a wide range of transport errors
                last_error = exc
            if attempt < self._retries - 1:
                self._sleep(self._backoff * 2**attempt)
        if last_error is not None:
            raise ProviderError(f"yfinance failed: {last_error}") from last_error
        return fn()  # consistently empty: return the empty answer instead of failing

    def history(self, symbols: Sequence[str], start: date) -> dict[str, list[PriceBar]]:
        result: dict[str, list[PriceBar]] = {}
        unique = list(dict.fromkeys(symbols))
        for i in range(0, len(unique), BATCH_SIZE):
            batch = unique[i : i + BATCH_SIZE]
            frame = self._call(
                partial(
                    yf.download,
                    batch,
                    start=start.isoformat(),
                    auto_adjust=False,
                    actions=True,  # Dividends and Stock Splits, read into PriceBar
                    rounding=True,
                    group_by="ticker",
                    multi_level_index=True,
                    threads=True,
                    progress=False,
                ),
                is_empty=_frame_empty,
            )
            for symbol in batch:
                bars = _bars(frame, symbol) if frame is not None else []
                if bars:
                    result[symbol] = bars
        return result

    def search(self, query: str, limit: int) -> list[Quote]:
        # Yahoo search takes 0.4-3 s; the same prefixes repeat across users while typing.
        key = (query.strip().lower(), limit)
        cached = _SEARCH_CACHE.get(key)
        if cached is not None:
            return cached
        quotes = self._search(query, limit)
        _SEARCH_CACHE.put(key, quotes)
        return quotes

    def _search(self, query: str, limit: int) -> list[Quote]:
        found = self._call(lambda: _yahoo_search(query, limit), is_empty=lambda _: False)
        quotes: list[Quote] = []
        for item in found or []:
            symbol = item.get("symbol")
            if not isinstance(symbol, str) or not symbol:
                continue
            name = item.get("longname") or item.get("shortname") or symbol
            quotes.append(
                Quote(
                    symbol=symbol,
                    name=str(name),
                    exchange=item.get("exchange"),
                    quote_type=item.get("quoteType"),
                )
            )
        return quotes[:limit]

    def quote(self, symbol: str) -> Quote | None:
        wanted = symbol.strip().upper()
        return next((q for q in self.search(wanted, 10) if q.symbol.upper() == wanted), None)
