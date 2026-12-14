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
ROUNDING_HALF_STEP = Decimal("0.005")
"""Prices come rounded to 2 places (yfinance rounding=True): each is off by up to half a cent."""
ADJUSTMENT_MARGIN = Decimal("0.001")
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
    rebased: int = 0
    """Assets whose whole price history was re-read because Yahoo rescaled it."""
    splits: int = 0
    """Splits stored that were new or changed."""
    purged: int = 0
    """Expired demo (anonymous) users deleted by the daily run."""

    def merge(self, other: "IngestReport") -> None:
        self.assets += other.assets
        self.prices += other.prices
        self.dividends += other.dividends
        self.fx += other.fx
        self.snapshots += other.snapshots
        self.failed.extend(other.failed)
        self.rebased += other.rebased
        self.splits += other.splits


def adjustment_moved(stored: tuple[Decimal, Decimal], fetched: PriceBar) -> bool:
    """Did Yahoo rescale adj_close for this date since it was stored?

    Compares the adjustment factor adj_close / close, which a new dividend (or split) changes for
    every earlier date. The tolerance covers the rounding of all four prices, so a penny stock's
    rounding noise does not count as a rescale.
    """
    old_close, old_adj = stored
    new_close, new_adj = fetched.close, fetched.adj_close
    if min(old_close, old_adj, new_close, new_adj) <= 0:
        return False
    tol = (
        ROUNDING_HALF_STEP * (1 / old_close + 1 / old_adj + 1 / new_close + 1 / new_adj)
        + ADJUSTMENT_MARGIN
    )
    return abs((new_adj / new_close) / (old_adj / old_close) - 1) > tol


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
        rescaled: list[Asset] = []
        resplit: list[Asset] = []
        for asset in tradable:
            bars = history.get(asset.provider_symbol, [])
            if asset.asset_class == "gold":
                bars = gold_to_thb(bars, rates)
            if not bars:
                report.failed.append(asset.provider_symbol)
                continue
            if not backfill and self._history_rescaled(asset, bars):
                rescaled.append(asset)
            source = self._gold_source if asset.asset_class == "gold" else self._provider.source
            report.prices += self._repo.upsert_prices(asset.id, bars, source)
            report.dividends += self._store_dividends(asset, bars)
            new_splits = self._store_splits(asset, bars)
            report.splits += new_splits
            if new_splits and not backfill:
                # Yahoo restated every earlier close and dividend in the new share units: the
                # whole stored history must follow, then every portfolio holding it.
                resplit.append(asset)
                if asset not in rescaled:
                    rescaled.append(asset)
            report.assets += 1
            if backfill:
                self._repo.mark_backfilled(asset.id, bars[0].date)
                if asset.asset_class in DIVIDEND_CLASSES:
                    self._repo.mark_dividends_from(asset.id, bars[0].date)
                report.snapshots += self._repo.refresh_snapshots_for_asset(asset.id)
        if rescaled:
            report.merge(self.rebase_adjusted(rescaled))
        for asset in resplit:
            report.snapshots += self._repo.refresh_snapshots_for_asset(asset.id)
        return report

    def _history_rescaled(self, asset: Asset, bars: Sequence[PriceBar]) -> bool:
        """Yahoo rescales every earlier adj_close when a dividend goes ex, but
        the daily run only re-reads 10 days: without a full re-read the stored series would
        drop by the dividend at that boundary and turn into a price-only return.
        """
        if asset.asset_class not in DIVIDEND_CLASSES:
            return False
        known = self._repo.dividend_dates(asset.id, bars[0].date)
        if any(b.dividend is not None and b.date not in known for b in bars):
            return True
        stored = self._repo.stored_bar(asset.id, bars[0].date)
        return stored is not None and adjustment_moved(stored, bars[0])

    def rebase_adjusted(self, assets: Sequence[Asset]) -> IngestReport:
        """Re-read the full history of `assets` and bring the stored rows in line with it.

        Rewrites close and adj_close of the rows already stored (never adds rows), the dividends
        and the splits. After a split Yahoo restates every earlier close and dividend in the new
        share units; transactions are converted with the splits table (see the stock_splits
        migration), so stored closes must be in today's units too. A split seen here for the first
        time (the one-off repair) rebuilds the snapshots of every portfolio holding the asset.
        """
        report = IngestReport()
        equities = [a for a in assets if a.asset_class in DIVIDEND_CLASSES]
        if not equities:
            return report
        start = min((a.backfilled_from or self._backfill_start()) for a in equities)
        history = self._provider.history([a.provider_symbol for a in equities], start)
        for asset in equities:
            bars = history.get(asset.provider_symbol, [])
            if not bars:
                report.failed.append(asset.provider_symbol)
                continue
            self._repo.rewrite_prices(asset.id, bars)
            self._store_dividends(asset, bars)  # restated amounts: rewrites, not new dividends
            new_splits = self._store_splits(asset, bars)
            report.splits += new_splits
            if new_splits:
                report.snapshots += self._repo.refresh_snapshots_for_asset(asset.id)
            report.rebased += 1
        return report

    def rebase_all(self, limit: int, offset: int) -> IngestReport:
        """One-off repair: rebase up to `limit` equities from `offset` (catalog order).

        `remaining` counts the equities after this batch; call again with offset + limit.
        """
        equities = [a for a in self._repo.list_assets() if a.asset_class in DIVIDEND_CLASSES]
        batch = equities[offset : offset + limit]
        report = self.rebase_adjusted(batch)
        report.assets = len(batch)
        report.remaining = max(len(equities) - offset - len(batch), 0)
        return report

    def _store_splits(self, asset: Asset, bars: Sequence[PriceBar]) -> int:
        """Store the splits in `bars` that are new or changed; returns how many."""
        if asset.asset_class not in DIVIDEND_CLASSES:
            return 0
        fetched = {b.date: b.split for b in bars if b.split is not None}
        if not fetched:
            return 0
        stored = self._repo.splits(asset.id)
        changed = [(d, r[0], r[1]) for d, r in sorted(fetched.items()) if stored.get(d) != r]
        return self._repo.upsert_splits(asset.id, changed, self._provider.source)

    def _store_dividends(self, asset: Asset, bars: Sequence[PriceBar]) -> int:
        if asset.asset_class not in DIVIDEND_CLASSES:
            return 0
        rows = [(b.date, b.dividend) for b in bars if b.dividend is not None]
        return self._repo.upsert_dividends(asset.id, rows, self._provider.source)

    def daily(self) -> IngestReport:
        start = self._today() - timedelta(days=DAILY_LOOKBACK_DAYS)
        # Before the refresh: no point rebuilding snapshots of portfolios about to be deleted.
        purged = self._repo.purge_expired_demo_users()
        report = self._ingest(self._repo.list_assets(), start, backfill=False)
        report.snapshots = self._repo.refresh_snapshots_since(start)
        report.purged = purged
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
