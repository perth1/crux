"""In-memory stand-ins for the provider and the ingest repository."""

import uuid
from collections.abc import Sequence
from dataclasses import replace
from datetime import date
from decimal import Decimal

from app.data.models import Asset, AssetSpec, PriceBar, Quote
from app.data.provider import ProviderError


def bars(*rows: tuple[str, str] | tuple[str, str, str]) -> list[PriceBar]:
    """(date, close) or (date, close, dividend per share)."""
    return [
        PriceBar(
            date.fromisoformat(r[0]),
            Decimal(r[1]),
            Decimal(r[1]),
            Decimal(r[2]) if len(r) == 3 else None,
        )
        for r in rows
    ]


class FakeProvider:
    source = "fake"

    def __init__(
        self,
        history: dict[str, list[PriceBar]] | None = None,
        quotes: list[Quote] | None = None,
        fail: bool = False,
    ) -> None:
        self.data = history or {}
        self.quotes = quotes or []
        self.fail = fail
        self.history_calls: list[tuple[tuple[str, ...], date]] = []

    def history(self, symbols: Sequence[str], start: date) -> dict[str, list[PriceBar]]:
        if self.fail:
            raise ProviderError("upstream down")
        self.history_calls.append((tuple(symbols), start))
        return {
            s: [b for b in self.data[s] if b.date >= start]
            for s in symbols
            if s in self.data and any(b.date >= start for b in self.data[s])
        }

    def search(self, query: str, limit: int) -> list[Quote]:
        if self.fail:
            raise ProviderError("upstream down")
        q = query.upper()
        return [x for x in self.quotes if q in x.symbol.upper() or q in x.name.upper()][:limit]

    def quote(self, symbol: str) -> Quote | None:
        return next((x for x in self.quotes if x.symbol == symbol.upper()), None)


class MemoryRepository:
    def __init__(self, assets: Sequence[Asset] = ()) -> None:
        self.assets: dict[str, Asset] = {a.provider_symbol: a for a in assets}
        # (close, source, adj_close)
        self.prices: dict[tuple[str, date], tuple[Decimal, str, Decimal]] = {}
        self.fx: dict[tuple[str, date], Decimal] = {}
        self.dividends: dict[tuple[str, date], Decimal] = {}
        self.split_rows: dict[tuple[str, date], tuple[int, int]] = {}
        self.refreshed_since: list[date] = []
        self.refreshed_assets: list[str] = []
        self.purges = 0

    def list_assets(
        self, *, only_unbackfilled: bool = False, only_without_dividends: bool = False
    ) -> list[Asset]:
        rows = sorted(self.assets.values(), key=lambda a: a.provider_symbol)
        return [
            a
            for a in rows
            if (not only_unbackfilled or a.backfilled_from is None)
            and (not only_without_dividends or a.dividends_from is None)
        ]

    def get_asset(self, provider_symbol: str) -> Asset | None:
        return self.assets.get(provider_symbol)

    def insert_asset(self, spec: AssetSpec) -> Asset:
        if spec.provider_symbol not in self.assets:
            self.assets[spec.provider_symbol] = Asset(
                id=str(uuid.uuid4()),
                provider_symbol=spec.provider_symbol,
                display_symbol=spec.display_symbol,
                name=spec.name,
                asset_class=spec.asset_class,
                currency=spec.currency,
                exchange=spec.exchange,
                backfilled_from=None,
            )
        return self.assets[spec.provider_symbol]

    def upsert_prices(self, asset_id: str, bars: Sequence[PriceBar], source: str) -> int:
        for b in bars:
            self.prices[(asset_id, b.date)] = (b.close, source, b.adj_close)
        return len(bars)

    def dividend_dates(self, asset_id: str, since: date) -> set[date]:
        return {d for (a, d) in self.dividends if a == asset_id and d >= since}

    def stored_bar(self, asset_id: str, on: date) -> tuple[Decimal, Decimal] | None:
        row = self.prices.get((asset_id, on))
        return (row[0], row[2]) if row else None

    def rewrite_prices(self, asset_id: str, bars: Sequence[PriceBar]) -> int:
        for b in bars:
            row = self.prices.get((asset_id, b.date))
            if row:
                self.prices[(asset_id, b.date)] = (b.close, row[1], b.adj_close)
        return len(bars)

    def splits(self, asset_id: str) -> dict[date, tuple[int, int]]:
        return {d: r for (a, d), r in self.split_rows.items() if a == asset_id}

    def upsert_splits(
        self, asset_id: str, rows: Sequence[tuple[date, int, int]], source: str
    ) -> int:
        for d, n, dn in rows:
            self.split_rows[(asset_id, d)] = (n, dn)
        return len(rows)

    def upsert_fx(self, pair: str, rates: Sequence[tuple[date, Decimal]]) -> int:
        for d, r in rates:
            self.fx[(pair, d)] = r
        return len(rates)

    def upsert_dividends(
        self, asset_id: str, rows: Sequence[tuple[date, Decimal]], source: str
    ) -> int:
        for d, a in rows:
            self.dividends[(asset_id, d)] = a
        return len(rows)

    def mark_dividends_from(self, asset_id: str, first_date: date) -> None:
        for sym, a in self.assets.items():
            if a.id == asset_id:
                current = a.dividends_from
                new = min(current, first_date) if current else first_date
                self.assets[sym] = replace(a, dividends_from=new)

    def fx_rates(self, pair: str, start: date) -> list[tuple[date, Decimal]]:
        rows = sorted((d, r) for (p, d), r in self.fx.items() if p == pair)
        before = [d for d, _ in rows if d <= start]
        floor = max(before) if before else start
        return [(d, r) for d, r in rows if d >= floor]

    def mark_backfilled(self, asset_id: str, first_date: date) -> None:
        for sym, a in self.assets.items():
            if a.id == asset_id:
                current = a.backfilled_from
                new = min(current, first_date) if current else first_date
                self.assets[sym] = replace(a, backfilled_from=new)

    def refresh_snapshots_since(self, start: date) -> int:
        self.refreshed_since.append(start)
        return 7

    def refresh_snapshots_for_asset(self, asset_id: str) -> int:
        self.refreshed_assets.append(asset_id)
        return 3

    def purge_expired_demo_users(self) -> int:
        self.purges += 1
        return 2

    def price(self, symbol: str, d: str) -> Decimal:
        return self.prices[(self.assets[symbol].id, date.fromisoformat(d))][0]

    def adj(self, symbol: str, d: str) -> Decimal:
        return self.prices[(self.assets[symbol].id, date.fromisoformat(d))][2]


def asset(symbol: str, cls: str, currency: str, backfilled: str | None = None) -> Asset:
    return Asset(
        id=str(uuid.uuid5(uuid.NAMESPACE_DNS, symbol)),
        provider_symbol=symbol,
        display_symbol=symbol.split(".")[0],
        name=symbol,
        asset_class=cls,  # type: ignore[arg-type]
        currency=currency,  # type: ignore[arg-type]
        exchange=None,
        backfilled_from=date.fromisoformat(backfilled) if backfilled else None,
    )
