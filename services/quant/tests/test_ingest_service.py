from datetime import date
from decimal import Decimal

import pytest

from app.data.models import FX_PAIR, Quote
from app.data.provider import FX_SYMBOL
from app.ingest.service import (
    AssetNotFoundError,
    IngestService,
    UnsupportedAssetError,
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
