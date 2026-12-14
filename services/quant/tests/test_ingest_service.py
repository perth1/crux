from datetime import date
from decimal import Decimal

import pytest

from app.data.models import FX_PAIR, PriceBar, Quote
from app.data.provider import FX_SYMBOL
from app.ingest.service import (
    AssetNotFoundError,
    IngestService,
    UnsupportedAssetError,
    adjustment_moved,
    gold_to_thb,
)
from tests.fakes import FakeProvider, MemoryRepository, asset, bars

TODAY = date(2026, 12, 12)

CATALOG = [
    asset("CASH-THB", "cash", "THB"),
    asset("PTT.BK", "th_equity", "THB"),
    asset("AAPL", "us_equity", "USD"),
    asset("GC=F", "gold", "THB"),
    asset("DEAD.BK", "th_equity", "THB"),
]

HISTORY = {
    FX_SYMBOL: bars(("2026-12-08", "34.00"), ("2026-12-11", "33.90")),
    "PTT.BK": bars(("2026-12-10", "37.00", "1.40"), ("2026-12-11", "37.80")),
    "AAPL": bars(("2026-12-11", "338.65")),
    # 12-09 and 12-10 carry the 12-08 rate forward; 12-11 uses its own.
    "GC=F": bars(("2026-12-09", "3700.00"), ("2026-12-10", "3720.50"), ("2026-12-11", "3753.40")),
}


def service(repo: MemoryRepository, provider: FakeProvider | None = None) -> IngestService:
    return IngestService(provider or FakeProvider(HISTORY), repo, today=lambda: TODAY)


def test_daily_upserts_prices_fx_and_refreshes_snapshots() -> None:
    repo = MemoryRepository(CATALOG)
    report = service(repo).daily()

    assert report.assets == 3
    assert report.failed == ["DEAD.BK"]
    assert report.fx == 2
    assert report.prices == 2 + 1 + 3
    assert repo.price("PTT.BK", "2026-12-11") == Decimal("37.80")
    assert repo.fx[(FX_PAIR, date(2026, 12, 11))] == Decimal("33.90")
    assert repo.refreshed_since == [date(2026, 12, 2)]  # 10-day lookback
    assert report.snapshots == 7
    assert (report.purged, repo.purges) == (2, 1)  # expired demo users, once per run
    # daily does not mark anything as backfilled
    assert all(a.backfilled_from is None for a in repo.assets.values())


def test_gold_is_stored_in_thb_per_ounce() -> None:
    repo = MemoryRepository(CATALOG)
    service(repo).daily()
    assert repo.price("GC=F", "2026-12-09") == Decimal("125800.0000")  # 3,700.00 x 34.00
    assert repo.price("GC=F", "2026-12-10") == Decimal("126497.0000")  # 3,720.50 x 34.00
    assert repo.price("GC=F", "2026-12-11") == Decimal("127240.2600")  # 3,753.40 x 33.90
    source = repo.prices[(repo.assets["GC=F"].id, date(2026, 12, 11))][1]
    assert source == f"fake:GC=F*{FX_PAIR}"


def test_gold_without_any_fx_is_not_stored() -> None:
    assert gold_to_thb(bars(("2026-12-11", "3753.40")), []) == []


def test_gold_before_first_rate_uses_the_first_rate() -> None:
    out = gold_to_thb(bars(("2026-12-01", "10")), [(date(2026, 12, 5), Decimal("34"))])
    assert out[0].close == Decimal("340.0000")


def test_cash_is_never_fetched() -> None:
    repo = MemoryRepository(CATALOG)
    provider = FakeProvider(HISTORY)
    service(repo, provider).daily()
    fetched = {s for symbols, _ in provider.history_calls for s in symbols}
    assert "CASH-THB" not in fetched


def test_backfill_pending_marks_first_date_and_refreshes_per_asset() -> None:
    repo = MemoryRepository(CATALOG)
    report = service(repo).backfill_pending(limit=2)  # AAPL, DEAD.BK (alphabetical, no cash)

    assert report.assets == 1 and report.failed == ["DEAD.BK"]
    assert repo.assets["AAPL"].backfilled_from == date(2026, 12, 11)
    assert repo.refreshed_assets == [repo.assets["AAPL"].id]
    # GC=F, PTT.BK pending + DEAD.BK still pending after failing
    assert report.remaining == 3

    again = service(repo).backfill_pending(limit=10)
    assert again.assets == 2 and again.remaining == 1  # only DEAD.BK is left


def test_backfill_reaches_back_ten_years() -> None:
    repo = MemoryRepository(CATALOG)
    provider = FakeProvider(HISTORY)
    service(repo, provider).backfill(repo.assets["PTT.BK"])
    assert provider.history_calls[0][1] == date(2016, 12, 12)


def test_add_inserts_classifies_and_backfills() -> None:
    repo = MemoryRepository(CATALOG)
    provider = FakeProvider(
        {**HISTORY, "NVDA": bars(("2026-12-10", "180.00"), ("2026-12-11", "182.25"))},
        quotes=[Quote("NVDA", "NVIDIA Corporation", "NMS", "EQUITY")],
    )
    added, report = service(repo, provider).add(" nvda ")

    assert added.provider_symbol == "NVDA"
    assert added.asset_class == "us_equity"
    assert added.backfilled_from == date(2026, 12, 10)
    assert report.prices == 2


def test_add_existing_backfilled_asset_does_no_work() -> None:
    repo = MemoryRepository([asset("PTT.BK", "th_equity", "THB", backfilled="2016-12-12")])
    provider = FakeProvider(HISTORY)
    added, report = service(repo, provider).add("PTT.BK")
    assert added.provider_symbol == "PTT.BK"
    assert report.prices == 0
    assert provider.history_calls == []


def test_add_unknown_symbol() -> None:
    with pytest.raises(AssetNotFoundError):
        service(MemoryRepository()).add("NOPE")


def test_add_unsupported_symbol() -> None:
    provider = FakeProvider(quotes=[Quote("NVDA.TO", "NVIDIA CDR", "TOR", "EQUITY")])
    with pytest.raises(UnsupportedAssetError):
        service(MemoryRepository(), provider).add("NVDA.TO")


def test_fx_history_is_fetched_once_then_only_the_tail() -> None:
    repo = MemoryRepository(CATALOG)
    provider = FakeProvider(HISTORY)
    svc = service(repo, provider)
    svc.daily()
    svc.daily()
    fx_starts = [start for symbols, start in provider.history_calls if symbols == (FX_SYMBOL,)]
    # first run: the full 10-day window; second run: stored FX covers it, refetch from
    # the last stored rate (12-11) minus the 10-day lookback, clamped to the window start
    assert fx_starts == [date(2026, 12, 2), date(2026, 12, 2)]

    repo.upsert_fx(FX_PAIR, [(date(2026, 11, 20), Decimal("34.5"))])
    svc.backfill(repo.assets["PTT.BK"])
    # stored FX starts in 2026, far after the 2016 backfill start: fetch the whole decade
    assert provider.history_calls[-2] == ((FX_SYMBOL,), date(2016, 12, 12))


def test_daily_stores_dividends_of_equities_only() -> None:
    repo = MemoryRepository(CATALOG)
    report = service(repo).daily()
    ptt = repo.assets["PTT.BK"].id
    assert repo.dividends == {(ptt, date(2026, 12, 10)): Decimal("1.40")}
    assert report.dividends == 1


def test_backfill_marks_dividends_checked_for_equities() -> None:
    repo = MemoryRepository(CATALOG)
    service(repo).backfill_pending(limit=10)
    assert repo.assets["PTT.BK"].dividends_from == date(2026, 12, 10)
    assert repo.assets["GC=F"].dividends_from is None  # gold pays no dividends


def test_backfill_dividends_pending() -> None:
    repo = MemoryRepository(
        [
            asset("PTT.BK", "th_equity", "THB", backfilled="2016-12-01"),
            asset("AAPL", "us_equity", "USD", backfilled="2016-12-01"),
            asset("GC=F", "gold", "THB", backfilled="2016-12-01"),
            asset("DEAD.BK", "th_equity", "THB", backfilled="2016-12-01"),
        ]
    )
    provider = FakeProvider(HISTORY)
    first = service(repo, provider).backfill_dividends_pending(limit=2)

    assert provider.history_calls == [(("AAPL", "DEAD.BK"), date(2016, 12, 12))]
    assert first.assets == 1 and first.failed == ["DEAD.BK"] and first.remaining == 2
    assert repo.prices == {}  # prices are not rewritten
    assert repo.refreshed_assets == []  # AAPL had no dividends: nothing to rebuild

    second = service(repo, provider).backfill_dividends_pending(limit=2)
    assert second.dividends == 1
    assert repo.refreshed_assets == [repo.assets["PTT.BK"].id]
    assert repo.assets["PTT.BK"].dividends_from == date(2026, 12, 10)


# --- adj_close rescaling (Yahoo rewrites every earlier adj_close when a dividend goes ex) ---


def bar(d: str, close: str, adj: str, dividend: str | None = None) -> PriceBar:
    return PriceBar(
        date.fromisoformat(d), Decimal(close), Decimal(adj), Decimal(dividend) if dividend else None
    )


def stored_ptt(adj_old: str = "95.00") -> tuple[MemoryRepository, str]:
    """PTT backfilled: an old row (outside the daily window) and one at the window start."""
    repo = MemoryRepository([asset("PTT.BK", "th_equity", "THB", backfilled="2016-12-12")])
    pid = repo.assets["PTT.BK"].id
    repo.upsert_prices(
        pid, [bar("2025-06-02", "100.00", adj_old), bar("2026-12-02", "100.00", "100.00")], "fake"
    )
    return repo, pid


def test_new_dividend_rebases_the_whole_adj_close_history_but_not_close() -> None:
    repo, _ = stored_ptt()
    # Yahoo after a 2.00 dividend going ex on 12-08: every earlier adj_close x 0.98
    provider = FakeProvider(
        {
            FX_SYMBOL: bars(("2026-12-08", "34.00")),
            "PTT.BK": [
                bar("2025-06-02", "100.00", "93.10"),
                bar("2026-12-02", "100.00", "98.00"),
                bar("2026-12-08", "98.00", "98.00", "2.00"),
            ],
        }
    )
    report = service(repo, provider).daily()
    assert report.rebased == 1
    assert repo.adj("PTT.BK", "2025-06-02") == Decimal("93.10")  # outside the 10-day window
    assert repo.adj("PTT.BK", "2026-12-02") == Decimal("98.00")
    assert repo.price("PTT.BK", "2025-06-02") == Decimal("100.00")  # close untouched
    assert provider.history_calls[-1] == (("PTT.BK",), date(2016, 12, 12))  # from backfilled_from
    # the next day the dividend is known and the factors agree: no second full read
    calls = len(provider.history_calls)
    assert service(repo, provider).daily().rebased == 0
    assert len(provider.history_calls) == calls + 2  # FX + the daily window only


def test_a_moved_adjustment_factor_rebases_even_without_a_dividend_row() -> None:
    repo, _ = stored_ptt()
    provider = FakeProvider(
        {
            FX_SYMBOL: bars(("2026-12-08", "34.00")),
            "PTT.BK": [bar("2025-06-02", "100.00", "90.00"), bar("2026-12-02", "100.00", "97.00")],
        }
    )
    assert service(repo, provider).daily().rebased == 1
    assert repo.adj("PTT.BK", "2025-06-02") == Decimal("90.00")


def test_rounding_noise_of_a_penny_stock_is_not_a_rescale() -> None:
    repo = MemoryRepository([asset("XYZ.BK", "th_equity", "THB", backfilled="2016-12-12")])
    repo.upsert_prices(repo.assets["XYZ.BK"].id, [bar("2026-12-02", "0.50", "0.49")], "fake")
    provider = FakeProvider(
        {FX_SYMBOL: bars(("2026-12-08", "34.00")), "XYZ.BK": [bar("2026-12-02", "0.50", "0.50")]}
    )
    assert service(repo, provider).daily().rebased == 0


def test_gold_and_crypto_are_never_rebased() -> None:
    assert not adjustment_moved((Decimal("100"), Decimal("100")), bar("2026-12-02", "100", "100"))
    repo = MemoryRepository([asset("BTC-USD", "crypto", "USD", backfilled="2016-12-12")])
    repo.upsert_prices(repo.assets["BTC-USD"].id, [bar("2026-12-02", "100.00", "100.00")], "fake")
    provider = FakeProvider(
        {
            FX_SYMBOL: bars(("2026-12-08", "34.00")),
            "BTC-USD": [bar("2026-12-02", "100.00", "50.00")],
        }
    )
    assert service(repo, provider).daily().rebased == 0


def test_rebase_all_pages_through_equities_and_only_rewrites_stored_rows() -> None:
    repo = MemoryRepository(
        [
            asset("AAPL", "us_equity", "USD", backfilled="2016-12-12"),
            asset("GC=F", "gold", "THB", backfilled="2016-12-12"),
            asset("PTT.BK", "th_equity", "THB", backfilled="2016-12-12"),
        ]
    )
    pid = repo.assets["PTT.BK"].id
    repo.upsert_prices(pid, [bar("2025-06-02", "100.00", "95.00")], "fake")
    provider = FakeProvider(
        {"PTT.BK": [bar("2025-06-02", "100.00", "93.10"), bar("2025-06-03", "101.00", "94.00")]}
    )
    first = service(repo, provider).rebase_all(limit=1, offset=0)  # AAPL: no data
    assert (first.assets, first.rebased, first.remaining, first.failed) == (1, 0, 1, ["AAPL"])
    second = service(repo, provider).rebase_all(limit=1, offset=1)
    assert (second.rebased, second.remaining) == (1, 0)
    assert repo.adj("PTT.BK", "2025-06-02") == Decimal("93.10")
    assert (pid, date(2025, 6, 3)) not in repo.prices  # rebase never inserts rows


# ── stock splits ────────────────────────────────────────────────────────────


def split_bar(d: str, close: str, ratio: tuple[int, int]) -> PriceBar:
    return PriceBar(date.fromisoformat(d), Decimal(close), Decimal(close), split=ratio)


def stored_nvda() -> tuple[MemoryRepository, str]:
    """NVDA backfilled before a 10-for-1 split: closes stored in the old share units."""
    repo = MemoryRepository([asset("NVDA", "us_equity", "USD", backfilled="2016-12-12")])
    nid = repo.assets["NVDA"].id
    old = [bar("2025-06-02", "1000.00", "990.00"), bar("2026-12-02", "1200.00", "1200.00")]
    repo.upsert_prices(nid, old, "fake")
    return repo, nid


def test_a_new_split_restates_the_whole_close_history_and_rebuilds_snapshots() -> None:
    repo, nid = stored_nvda()
    # Yahoo after the split went ex on 12-08: every earlier close, in the new units
    provider = FakeProvider(
        {
            FX_SYMBOL: bars(("2026-12-08", "34.00")),
            "NVDA": [
                bar("2025-06-02", "100.00", "99.00"),
                bar("2026-12-02", "120.00", "120.00"),
                split_bar("2026-12-08", "121.00", (10, 1)),
            ],
        }
    )
    report = service(repo, provider).daily()
    assert (report.splits, report.rebased) == (1, 1)
    assert repo.splits(nid) == {date(2026, 12, 8): (10, 1)}
    assert repo.price("NVDA", "2025-06-02") == Decimal("100.00")  # outside the daily window
    assert repo.adj("NVDA", "2025-06-02") == Decimal("99.00")
    assert repo.price("NVDA", "2026-12-02") == Decimal("120.00")
    assert repo.refreshed_assets == [nid]  # the whole history of every portfolio holding it
    # the next day the split is known: no second full read, no rebuild
    calls = len(provider.history_calls)
    again = service(repo, provider).daily()
    assert (again.splits, again.rebased) == (0, 0)
    assert len(provider.history_calls) == calls + 2
    assert repo.refreshed_assets == [nid]


def test_backfill_stores_past_splits_without_an_extra_rebuild() -> None:
    repo = MemoryRepository([asset("NVDA", "us_equity", "USD")])
    provider = FakeProvider(
        {
            FX_SYMBOL: bars(("2016-12-12", "35.00")),
            "NVDA": [bar("2021-07-19", "18.00", "18.00"), split_bar("2021-07-20", "18.50", (4, 1))],
        }
    )
    report = service(repo, provider).backfill_pending(limit=5)
    nid = repo.assets["NVDA"].id
    assert report.splits == 1
    assert repo.splits(nid) == {date(2021, 7, 20): (4, 1)}
    assert repo.refreshed_assets == [nid]  # once, as for any backfill
    assert len(provider.history_calls) == 2  # FX + the backfill: no rebase


def test_rebase_all_stores_splits_missed_before_and_rebuilds_only_then() -> None:
    repo, nid = stored_nvda()
    provider = FakeProvider(
        {
            "NVDA": [
                bar("2025-06-02", "100.00", "99.00"),
                split_bar("2026-06-10", "110.00", (10, 1)),
                bar("2026-12-02", "120.00", "120.00"),
            ]
        }
    )
    first = service(repo, provider).rebase_all(limit=5, offset=0)
    assert (first.rebased, first.splits) == (1, 1)
    assert repo.price("NVDA", "2025-06-02") == Decimal("100.00")
    assert repo.refreshed_assets == [nid]
    second = service(repo, provider).rebase_all(limit=5, offset=0)
    assert (second.rebased, second.splits) == (1, 0)
    assert repo.refreshed_assets == [nid]  # nothing new: no second rebuild


def test_splits_are_stored_for_equities_only() -> None:
    repo = MemoryRepository([asset("BTC-USD", "crypto", "USD", backfilled="2016-12-12")])
    provider = FakeProvider(
        {
            FX_SYMBOL: bars(("2026-12-08", "34.00")),
            "BTC-USD": [split_bar("2026-12-08", "100.00", (2, 1))],
        }
    )
    assert service(repo, provider).daily().splits == 0
    assert repo.split_rows == {}
