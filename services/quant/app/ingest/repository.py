"""Database access for the ingest job, as the least-privileged role `crux_ingest`.

That role may read and write assets, prices_daily, fx_daily, dividends and splits and call the
snapshot refresh functions (which also rebuild automatic dividend transactions);
it cannot read any user table (enforced in the migration and tested with pgTAP).
"""

from collections.abc import Sequence
from datetime import date
from decimal import Decimal
from typing import Any, Protocol

import psycopg
from psycopg.rows import dict_row

from app.data.models import Asset, AssetSpec, PriceBar


class IngestRepository(Protocol):
    def list_assets(
        self, *, only_unbackfilled: bool = False, only_without_dividends: bool = False
    ) -> list[Asset]: ...
    def get_asset(self, provider_symbol: str) -> Asset | None: ...
    def insert_asset(self, spec: AssetSpec) -> Asset: ...
    def upsert_prices(self, asset_id: str, bars: Sequence[PriceBar], source: str) -> int: ...
    def upsert_fx(self, pair: str, rates: Sequence[tuple[date, Decimal]]) -> int: ...
    def upsert_dividends(
        self, asset_id: str, rows: Sequence[tuple[date, Decimal]], source: str
    ) -> int: ...
    def mark_dividends_from(self, asset_id: str, first_date: date) -> None: ...
    def fx_rates(self, pair: str, start: date) -> list[tuple[date, Decimal]]:
        """Rates from the last one on or before `start` onward, oldest first."""
        ...

    def mark_backfilled(self, asset_id: str, first_date: date) -> None: ...
    def dividend_dates(self, asset_id: str, since: date) -> set[date]: ...
    def stored_bar(self, asset_id: str, on: date) -> tuple[Decimal, Decimal] | None:
        """(close, adj_close) stored for that date, if any."""
        ...

    def rewrite_prices(self, asset_id: str, bars: Sequence[PriceBar]) -> int:
        """Rewrite close and adj_close of rows already stored; missing dates are left alone."""
        ...

    def splits(self, asset_id: str) -> dict[date, tuple[int, int]]: ...
    def upsert_splits(
        self, asset_id: str, rows: Sequence[tuple[date, int, int]], source: str
    ) -> int: ...

    def refresh_snapshots_since(self, start: date) -> int: ...
    def refresh_snapshots_for_asset(self, asset_id: str) -> int: ...
    def purge_expired_demo_users(self) -> int:
        """Delete anonymous (demo) users older than seven days, with their portfolios."""
        ...


_ASSET_COLUMNS = (
    "id::text, provider_symbol, display_symbol, name, asset_class::text, currency, exchange, "
    "backfilled_from, dividends_from"
)


def _asset(row: dict[str, Any]) -> Asset:
    return Asset(
        id=row["id"],
        provider_symbol=row["provider_symbol"],
        display_symbol=row["display_symbol"],
        name=row["name"],
        asset_class=row["asset_class"],
        currency=row["currency"],
        exchange=row["exchange"],
        backfilled_from=row["backfilled_from"],
        dividends_from=row["dividends_from"],
    )


def connect(database_url: str) -> psycopg.Connection[dict[str, Any]]:
    # prepare_threshold=None: Supabase's pooler (transaction mode) can't keep prepared statements.
    return psycopg.connect(
        database_url,
        autocommit=True,
        prepare_threshold=None,
        row_factory=dict_row,
        connect_timeout=10,
    )


class PostgresRepository:
    def __init__(self, conn: psycopg.Connection[dict[str, Any]]) -> None:
        self._conn = conn

    def list_assets(
        self, *, only_unbackfilled: bool = False, only_without_dividends: bool = False
    ) -> list[Asset]:
        where = "is_active"
        if only_unbackfilled:
            where += " and backfilled_from is null"
        if only_without_dividends:
            where += " and dividends_from is null"
        rows = self._conn.execute(
            f"select {_ASSET_COLUMNS} from public.assets where {where} order by provider_symbol"  # noqa: S608
        ).fetchall()
        return [_asset(r) for r in rows]

    def get_asset(self, provider_symbol: str) -> Asset | None:
        row = self._conn.execute(
            f"select {_ASSET_COLUMNS} from public.assets where provider_symbol = %s",  # noqa: S608
            (provider_symbol,),
        ).fetchone()
        return _asset(row) if row else None

    def insert_asset(self, spec: AssetSpec) -> Asset:
        self._conn.execute(
            "insert into public.assets "
            "(provider_symbol, display_symbol, name, asset_class, currency, exchange) "
            "values (%s, %s, %s, %s::public.asset_class, %s, %s) "
            "on conflict (provider_symbol) do nothing",
            (
                spec.provider_symbol,
                spec.display_symbol,
                spec.name,
                spec.asset_class,
                spec.currency,
                spec.exchange,
            ),
        )
        asset = self.get_asset(spec.provider_symbol)
        if asset is None:  # pragma: no cover - the insert above guarantees a row
            raise RuntimeError(f"asset {spec.provider_symbol} missing after insert")
        return asset

    def upsert_prices(self, asset_id: str, bars: Sequence[PriceBar], source: str) -> int:
        if not bars:
            return 0
        with self._conn.cursor() as cur:
            cur.executemany(
                "insert into public.prices_daily (asset_id, date, close, adj_close, source) "
                "values (%s, %s, %s, %s, %s) "
                "on conflict (asset_id, date) do update set "
                "close = excluded.close, adj_close = excluded.adj_close, source = excluded.source "
                "where (prices_daily.close, prices_daily.adj_close) "
                "is distinct from (excluded.close, excluded.adj_close)",
                [(asset_id, b.date, b.close, b.adj_close, source) for b in bars],
            )
        return len(bars)

    def upsert_fx(self, pair: str, rates: Sequence[tuple[date, Decimal]]) -> int:
        if not rates:
            return 0
        with self._conn.cursor() as cur:
            cur.executemany(
                "insert into public.fx_daily (pair, date, rate) values (%s, %s, %s) "
                "on conflict (pair, date) do update set rate = excluded.rate "
                "where fx_daily.rate is distinct from excluded.rate",
                [(pair, d, r) for d, r in rates],
            )
        return len(rates)

    def upsert_dividends(
        self, asset_id: str, rows: Sequence[tuple[date, Decimal]], source: str
    ) -> int:
        if not rows:
            return 0
        with self._conn.cursor() as cur:
            cur.executemany(
                "insert into public.dividends (asset_id, ex_date, amount, source) "
                "values (%s, %s, %s, %s) "
                "on conflict (asset_id, ex_date) do update set "
                "amount = excluded.amount, source = excluded.source "
                "where dividends.amount is distinct from excluded.amount",
                [(asset_id, d, a, source) for d, a in rows],
            )
        return len(rows)

    def mark_dividends_from(self, asset_id: str, first_date: date) -> None:
        self._conn.execute(
            "update public.assets set dividends_from = least(coalesce(dividends_from, %s), %s) "
            "where id = %s",
            (first_date, first_date, asset_id),
        )

    def fx_rates(self, pair: str, start: date) -> list[tuple[date, Decimal]]:
        rows = self._conn.execute(
            "select date, rate from public.fx_daily where pair = %(pair)s and date >= coalesce("
            "  (select max(date) from public.fx_daily where pair = %(pair)s and date <= %(start)s),"
            "  %(start)s) "
            "order by date",
            {"pair": pair, "start": start},
        ).fetchall()
        return [(r["date"], r["rate"]) for r in rows]

    def mark_backfilled(self, asset_id: str, first_date: date) -> None:
        self._conn.execute(
            "update public.assets set backfilled_from = least(coalesce(backfilled_from, %s), %s) "
            "where id = %s",
            (first_date, first_date, asset_id),
        )

    def dividend_dates(self, asset_id: str, since: date) -> set[date]:
        rows = self._conn.execute(
            "select ex_date from public.dividends where asset_id = %s and ex_date >= %s",
            (asset_id, since),
        ).fetchall()
        return {r["ex_date"] for r in rows}

    def stored_bar(self, asset_id: str, on: date) -> tuple[Decimal, Decimal] | None:
        row = self._conn.execute(
            "select close, adj_close from public.prices_daily where asset_id = %s and date = %s",
            (asset_id, on),
        ).fetchone()
        return (row["close"], row["adj_close"]) if row else None

    def rewrite_prices(self, asset_id: str, bars: Sequence[PriceBar]) -> int:
        if not bars:
            return 0
        with self._conn.cursor() as cur:
            cur.executemany(
                "update public.prices_daily set close = %(close)s, adj_close = %(adj)s "
                "where asset_id = %(id)s and date = %(date)s "
                "and (close, adj_close) is distinct from (%(close)s, %(adj)s)",
                [
                    {"close": b.close, "adj": b.adj_close, "id": asset_id, "date": b.date}
                    for b in bars
                ],
            )
        return len(bars)

    def splits(self, asset_id: str) -> dict[date, tuple[int, int]]:
        rows = self._conn.execute(
            "select ex_date, numerator, denominator from public.splits where asset_id = %s",
            (asset_id,),
        ).fetchall()
        return {r["ex_date"]: (r["numerator"], r["denominator"]) for r in rows}

    def upsert_splits(
        self, asset_id: str, rows: Sequence[tuple[date, int, int]], source: str
    ) -> int:
        if not rows:
            return 0
        with self._conn.cursor() as cur:
            cur.executemany(
                "insert into public.splits (asset_id, ex_date, numerator, denominator, source) "
                "values (%s, %s, %s, %s, %s) "
                "on conflict (asset_id, ex_date) do update set "
                "numerator = excluded.numerator, denominator = excluded.denominator, "
                "source = excluded.source",
                [(asset_id, d, n, dn, source) for d, n, dn in rows],
            )
        return len(rows)

    def refresh_snapshots_since(self, start: date) -> int:
        row = self._conn.execute(
            "select public.refresh_snapshots_since(%s) as n", (start,)
        ).fetchone()
        return int(row["n"]) if row else 0

    def refresh_snapshots_for_asset(self, asset_id: str) -> int:
        row = self._conn.execute(
            "select public.refresh_snapshots_for_asset(%s) as n", (asset_id,)
        ).fetchone()
        return int(row["n"]) if row else 0

    def purge_expired_demo_users(self) -> int:
        row = self._conn.execute("select public.purge_expired_demo_users() as n").fetchone()
        return int(row["n"]) if row else 0
