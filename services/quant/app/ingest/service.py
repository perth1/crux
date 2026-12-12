"""Daily price ingest, history backfill and on-demand asset adds (PLAN.md §4.2 Ingest Job)."""

import bisect
from collections.abc import Callable, Sequence
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta
from decimal import Decimal
from zoneinfo import ZoneInfo

from app.data.classify import classify
from app.data.models import FX_PAIR, Asset, PriceBar
from app.data.provider import FX_SYMBOL, PriceProvider
from app.ingest.repository import IngestRepository

DAILY_LOOKBACK_DAYS = 10
"""Re-read the last 10 days on every run: Yahoo revises recent closes."""

BACKFILL_YEARS = 10
DIVIDEND_CLASSES = ("th_equity", "us_equity")
"""Only listed equities and ETFs pay cash dividends; gold and crypto never do."""
FX_COVERAGE_SLACK_DAYS = 7
"""Stored FX counts as covering a start date if it begins within a week of it (holidays)."""
GOLD_THB_PLACES = Decimal("0.0001")
BANGKOK = ZoneInfo("Asia/Bangkok")


def bangkok_today() -> date:
    return datetime.now(BANGKOK).date()


class UnsupportedAssetError(Exception):
    """The symbol exists upstream but is not a class/currency the app can value."""


class AssetNotFoundError(Exception):
    """The provider has no quote with this exact symbol."""


@dataclass
class IngestReport:
    assets: int = 0
    prices: int = 0
    dividends: int = 0
    fx: int = 0
    snapshots: int = 0
    failed: list[str] = field(default_factory=list)
    remaining: int = 0

    def merge(self, other: "IngestReport") -> None:
        self.assets += other.assets
        self.prices += other.prices
        self.dividends += other.dividends
        self.fx += other.fx
        self.snapshots += other.snapshots
        self.failed.extend(other.failed)


def gold_to_thb(bars: Sequence[PriceBar], rates: Sequence[tuple[date, Decimal]]) -> list[PriceBar]:
    """USD/oz bars → THB/oz using USDTHB carried forward (PLAN.md §6.5).

    A bar dated before the first known rate uses that first rate; with no rates at all the bars
    are dropped rather than stored in the wrong currency.
    """
    if not rates:
        return []
    days = [d for d, _ in rates]
    out: list[PriceBar] = []
    for bar in bars:
        i = bisect.bisect_right(days, bar.date) - 1
        rate = rates[max(i, 0)][1]
        out.append(
            PriceBar(
                date=bar.date,
                close=(bar.close * rate).quantize(GOLD_THB_PLACES),
                adj_close=(bar.adj_close * rate).quantize(GOLD_THB_PLACES),
            )
        )
    return out


class IngestService:
    def __init__(
        self,
        provider: PriceProvider,
        repo: IngestRepository,
        today: Callable[[], date] = bangkok_today,
    ) -> None:
        self._provider = provider
        self._repo = repo
        self._today = today

    @property
    def _gold_source(self) -> str:
        return f"{self._provider.source}:GC=F*{FX_PAIR}"

    def _sync_fx(self, start: date) -> int:
        """Fetch USDTHB from `start`, or just the recent tail if stored FX covers it."""
        known = self._repo.fx_rates(FX_PAIR, start)
        fetch_from = start
        if known and known[0][0] <= start + timedelta(days=FX_COVERAGE_SLACK_DAYS):
            fetch_from = max(start, known[-1][0] - timedelta(days=DAILY_LOOKBACK_DAYS))
        fx_bars = self._provider.history([FX_SYMBOL], fetch_from).get(FX_SYMBOL, [])
        return self._repo.upsert_fx(FX_PAIR, [(b.date, b.close) for b in fx_bars])

    def _ingest(self, assets: Sequence[Asset], start: date, *, backfill: bool) -> IngestReport:
        report = IngestReport()

        report.fx = self._sync_fx(start)
        rates = self._repo.fx_rates(FX_PAIR, start)

        tradable = [a for a in assets if a.asset_class != "cash"]
        history = self._provider.history([a.provider_symbol for a in tradable], start)
        for asset in tradable:
            bars = history.get(asset.provider_symbol, [])
            if asset.asset_class == "gold":
                bars = gold_to_thb(bars, rates)
            if not bars:
                report.failed.append(asset.provider_symbol)
                continue
            source = self._gold_source if asset.asset_class == "gold" else self._provider.source
            report.prices += self._repo.upsert_prices(asset.id, bars, source)
            report.dividends += self._store_dividends(asset, bars)
            report.assets += 1
            if backfill:
                self._repo.mark_backfilled(asset.id, bars[0].date)
                if asset.asset_class in DIVIDEND_CLASSES:
                    self._repo.mark_dividends_from(asset.id, bars[0].date)
                report.snapshots += self._repo.refresh_snapshots_for_asset(asset.id)
        return report

    def _store_dividends(self, asset: Asset, bars: Sequence[PriceBar]) -> int:
        if asset.asset_class not in DIVIDEND_CLASSES:
            return 0
        rows = [(b.date, b.dividend) for b in bars if b.dividend is not None]
        return self._repo.upsert_dividends(asset.id, rows, self._provider.source)

    def daily(self) -> IngestReport:
        start = self._today() - timedelta(days=DAILY_LOOKBACK_DAYS)
        report = self._ingest(self._repo.list_assets(), start, backfill=False)
        report.snapshots = self._repo.refresh_snapshots_since(start)
        return report

    def _backfill_start(self) -> date:
        today = self._today()
        return today.replace(year=today.year - BACKFILL_YEARS, day=min(today.day, 28))

    def backfill(self, asset: Asset) -> IngestReport:
        return self._ingest([asset], self._backfill_start(), backfill=True)

    def backfill_pending(self, limit: int) -> IngestReport:
        """Backfill up to `limit` assets with no history yet; `remaining` says how many are left.

        Failed symbols stay pending, so the caller should stop when a round makes no progress.
        """
        pending = [
            a for a in self._repo.list_assets(only_unbackfilled=True) if a.asset_class != "cash"
        ]
        batch = pending[:limit]
        report = (
            self._ingest(batch, self._backfill_start(), backfill=True) if batch else IngestReport()
        )
        report.remaining = len(pending) - report.assets
        return report

    def backfill_dividends_pending(self, limit: int) -> IngestReport:
        """Fetch 10 years of dividends for up to `limit` equities never checked for them.

        For assets backfilled before dividends were tracked. Prices are not rewritten; portfolios
        holding an asset with new dividends get their dividend rows and snapshots rebuilt.
        """
        pending = [
            a
            for a in self._repo.list_assets(only_without_dividends=True)
            if a.asset_class in DIVIDEND_CLASSES
        ]
        batch = pending[:limit]
        report = IngestReport()
        if batch:
            start = self._backfill_start()
            history = self._provider.history([a.provider_symbol for a in batch], start)
            for asset in batch:
                bars = history.get(asset.provider_symbol, [])
                if not bars:
                    report.failed.append(asset.provider_symbol)
                    continue
                stored = self._store_dividends(asset, bars)
                self._repo.mark_dividends_from(asset.id, bars[0].date)
                report.dividends += stored
                report.assets += 1
                if stored:
                    report.snapshots += self._repo.refresh_snapshots_for_asset(asset.id)
        report.remaining = len(pending) - report.assets
        return report

    def add(self, symbol: str) -> tuple[Asset, IngestReport]:
        """Return the catalog asset for `symbol`, inserting and backfilling it if it is new."""
        wanted = symbol.strip().upper()
        asset = self._repo.get_asset(wanted)
        if asset is None:
            quote = self._provider.quote(wanted)
            if quote is None:
                raise AssetNotFoundError(wanted)
            spec = classify(quote)
            if spec is None:
                raise UnsupportedAssetError(wanted)
            asset = self._repo.insert_asset(spec)
        if asset.backfilled_from is not None or asset.asset_class == "cash":
            return asset, IngestReport()
        report = self.backfill(asset)
        refreshed = self._repo.get_asset(asset.provider_symbol)
        return refreshed or asset, report
