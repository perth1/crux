from datetime import date
from decimal import Decimal
from typing import Any

import pandas as pd
import pytest

from app.data import yfinance_provider as yfp
from app.data.provider import ProviderError
from app.data.ttl_cache import TTLCache


def test_to_decimal() -> None:
    assert yfp.to_decimal(38.3) == Decimal("38.3")
    assert yfp.to_decimal(0.000012) == Decimal("1.2e-05")
    assert yfp.to_decimal(float("nan")) is None
    assert yfp.to_decimal(0.0) is None
    assert yfp.to_decimal(-1.0) is None
    assert yfp.to_decimal(None) is None
    assert yfp.to_decimal(True) is None


def _frame() -> pd.DataFrame:
    index = pd.DatetimeIndex(["2026-12-10", "2026-12-11"], name="Date")
    columns = pd.MultiIndex.from_product([["PTT.BK"], ["Close", "Adj Close"]])
    return pd.DataFrame([[37.0, 36.5], [37.8, float("nan")]], index=index, columns=columns)


def test_history_parses_batches(monkeypatch: pytest.MonkeyPatch) -> None:
    calls: list[Any] = []

    def fake_download(tickers: list[str], **kwargs: Any) -> pd.DataFrame:
        calls.append((tickers, kwargs))
        return _frame()

    monkeypatch.setattr("app.data.yfinance_provider.yf.download", fake_download)
    out = yfp.YFinanceProvider(sleep=lambda _: None).history(
        ["PTT.BK", "MISSING.BK"], date(2026, 12, 1)
    )

    assert list(out) == ["PTT.BK"]
    assert [b.close for b in out["PTT.BK"]] == [Decimal("37.0"), Decimal("37.8")]
    assert out["PTT.BK"][1].adj_close == Decimal("37.8")  # NaN adj falls back to close
    assert calls[0][1]["rounding"] is True and calls[0][1]["auto_adjust"] is False


def test_history_retries_then_raises(monkeypatch: pytest.MonkeyPatch) -> None:
    attempts = 0
    waits: list[float] = []

    def boom(*_: Any, **__: Any) -> pd.DataFrame:
        nonlocal attempts
        attempts += 1
        raise RuntimeError("429 Too Many Requests")

    monkeypatch.setattr("app.data.yfinance_provider.yf.download", boom)
    provider = yfp.YFinanceProvider(retries=3, backoff_seconds=1, sleep=waits.append)
    with pytest.raises(ProviderError):
        provider.history(["PTT.BK"], date(2026, 12, 1))
    assert attempts == 3
    assert waits == [1, 2]


def test_history_recovers_after_a_failure(monkeypatch: pytest.MonkeyPatch) -> None:
    results: list[Any] = [RuntimeError("timeout"), _frame()]

    def flaky(*_: Any, **__: Any) -> pd.DataFrame:
        r = results.pop(0)
        if isinstance(r, Exception):
            raise r
        return r  # type: ignore[no-any-return]

    monkeypatch.setattr("app.data.yfinance_provider.yf.download", flaky)
    out = yfp.YFinanceProvider(sleep=lambda _: None).history(["PTT.BK"], date(2026, 12, 1))
    assert "PTT.BK" in out


def test_quote_matches_exact_symbol(monkeypatch: pytest.MonkeyPatch) -> None:
    class FakeSearch:
        def __init__(self, query: str, **_: Any) -> None:
            self.quotes = [
                {
                    "symbol": "KBANK-R.BK",
                    "shortname": "KBANK NVDR",
                    "exchange": "SET",
                    "quoteType": "EQUITY",
                },
                {
                    "symbol": "KBANK.BK",
                    "longname": "Kasikornbank",
                    "exchange": "SET",
                    "quoteType": "EQUITY",
                },
                {"shortname": "no symbol"},
            ]
            self.response = {"quotes": self.quotes}

    monkeypatch.setattr("app.data.yfinance_provider.yf.Search", FakeSearch)
    quote = yfp.YFinanceProvider(sleep=lambda _: None).quote("kbank.bk")
    assert quote is not None
    assert quote.symbol == "KBANK.BK" and quote.name == "Kasikornbank"


def test_search_is_cached(monkeypatch: pytest.MonkeyPatch) -> None:
    calls: list[str] = []

    class FakeSearch:
        def __init__(self, query: str, **_: object) -> None:
            calls.append(query)
            self.quotes = [
                {"symbol": "PLTR", "longname": "Palantir", "exchange": "NMS", "quoteType": "EQUITY"}
            ]
            self.response = {"quotes": self.quotes}

    monkeypatch.setattr("app.data.yfinance_provider.yf.Search", FakeSearch)
    monkeypatch.setattr(yfp, "_SEARCH_CACHE", TTLCache(ttl_seconds=60, max_entries=8))
    provider = yfp.YFinanceProvider()
    first = provider.search("Palantir", 8)
    second = provider.search(" palantir ", 8)
    assert [q.symbol for q in first] == ["PLTR"]
    assert second == first
    assert calls == ["Palantir"]


def test_rate_limited_search_retries_and_is_not_cached(monkeypatch: pytest.MonkeyPatch) -> None:
    """yfinance hides a 429 as an empty result; that must not become "no such asset" for hours."""
    replies: list[dict[str, Any]] = [
        {},  # non-JSON reply (429): yfinance leaves the response empty
        {
            "quotes": [
                {"symbol": "DFTX", "longname": "Definium", "exchange": "NMS", "quoteType": "EQUITY"}
            ]
        },
    ]
    cleared: list[bool] = []

    class FakeSearch:
        def __init__(self, query: str, **_: object) -> None:
            self.response = replies.pop(0)
            self.quotes = self.response.get("quotes", [])

    monkeypatch.setattr("app.data.yfinance_provider.yf.Search", FakeSearch)
    monkeypatch.setattr(
        "app.data.yfinance_provider.yf.data.YfData.cache_get",
        type("C", (), {"cache_clear": staticmethod(lambda: cleared.append(True))}),
    )
    monkeypatch.setattr(yfp, "_SEARCH_CACHE", TTLCache(ttl_seconds=60, max_entries=8))
    found = yfp.YFinanceProvider(sleep=lambda _: None).search("DFTX", 8)
    assert [q.symbol for q in found] == ["DFTX"]
    assert cleared == [True]  # the bad raw reply is dropped from yfinance's own cache


def test_search_keeps_failing_raises_and_caches_nothing(monkeypatch: pytest.MonkeyPatch) -> None:
    class FakeSearch:
        def __init__(self, query: str, **_: object) -> None:
            self.response: dict[str, Any] = {}
            self.quotes: list[Any] = []

    monkeypatch.setattr("app.data.yfinance_provider.yf.Search", FakeSearch)
    cache: TTLCache[tuple[str, int], list[Any]] = TTLCache(ttl_seconds=60, max_entries=8)
    monkeypatch.setattr(yfp, "_SEARCH_CACHE", cache)
    with pytest.raises(ProviderError):
        yfp.YFinanceProvider(sleep=lambda _: None).search("DFTX", 8)
    assert cache.get(("dftx", 8)) is None


def test_search_with_no_match_is_an_answer(monkeypatch: pytest.MonkeyPatch) -> None:
    class FakeSearch:
        def __init__(self, query: str, **_: object) -> None:
            self.response: dict[str, Any] = {"quotes": []}
            self.quotes: list[Any] = []

    monkeypatch.setattr("app.data.yfinance_provider.yf.Search", FakeSearch)
    monkeypatch.setattr(yfp, "_SEARCH_CACHE", TTLCache(ttl_seconds=60, max_entries=8))
    assert yfp.YFinanceProvider(sleep=lambda _: None).search("ZZZZQ", 8) == []


def test_history_reads_dividends(monkeypatch: pytest.MonkeyPatch) -> None:
    index = pd.DatetimeIndex(["2026-10-06", "2026-10-07"], name="Date")
    columns = pd.MultiIndex.from_product([["PTT.BK"], ["Close", "Adj Close", "Dividends"]])
    frame = pd.DataFrame([[36.0, 36.0, 0.0], [34.75, 34.75, 1.4]], index=index, columns=columns)
    calls: list[Any] = []

    def fake_download(tickers: list[str], **kwargs: Any) -> pd.DataFrame:
        calls.append(kwargs)
        return frame

    monkeypatch.setattr("app.data.yfinance_provider.yf.download", fake_download)
    out = yfp.YFinanceProvider(sleep=lambda _: None).history(["PTT.BK"], date(2026, 10, 1))
    assert [b.dividend for b in out["PTT.BK"]] == [None, Decimal("1.4")]
    assert calls[0]["actions"] is True


def test_to_split() -> None:
    assert yfp.to_split(10.0) == (10, 1)
    assert yfp.to_split(0.333333) == (1, 3)  # 1-for-3 reverse split as Yahoo sends it
    assert yfp.to_split(1.5) == (3, 2)
    assert yfp.to_split(0.0) is None
    assert yfp.to_split(1.0) is None
    assert yfp.to_split(float("nan")) is None
    assert yfp.to_split(None) is None


def test_history_reads_splits(monkeypatch: pytest.MonkeyPatch) -> None:
    index = pd.DatetimeIndex(["2024-06-07", "2024-06-10"], name="Date")
    columns = pd.MultiIndex.from_product(
        [["NVDA"], ["Close", "Adj Close", "Dividends", "Stock Splits"]]
    )
    frame = pd.DataFrame(
        [[120.88, 120.86, 0.0, 0.0], [121.79, 121.77, 0.0, 10.0]], index=index, columns=columns
    )
    monkeypatch.setattr("app.data.yfinance_provider.yf.download", lambda *a, **k: frame)
    out = yfp.YFinanceProvider(sleep=lambda _: None).history(["NVDA"], date(2024, 6, 1))
    assert [b.split for b in out["NVDA"]] == [None, (10, 1)]
