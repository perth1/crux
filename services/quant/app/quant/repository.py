"""Read-only market data for the quant tools: catalog rows, adjusted closes and USDTHB.

Uses the same least-privileged role as ingest (it can read assets, prices_daily and fx_daily,
never a user table) on a read-only connection.
"""

from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date
from typing import Any, Literal, Protocol

import psycopg

FX_PAIR = "USDTHB"


@dataclass(frozen=True)
class AssetMeta:
    id: str
    display_symbol: str
    currency: Literal["THB", "USD"]
    asset_class: str


class MarketData(Protocol):
    def assets(self, ids: Sequence[str]) -> list[AssetMeta]: ...
    def prices(self, ids: Sequence[str], start: date) -> dict[str, list[tuple[date, float]]]: ...
    def fx(self, start: date) -> list[tuple[date, float]]:
        """USDTHB from the last rate on or before `start` onward, oldest first."""
        ...


class PostgresMarketData:
    def __init__(self, conn: psycopg.Connection[dict[str, Any]]) -> None:
        self._conn = conn

    def assets(self, ids: Sequence[str]) -> list[AssetMeta]:
        rows = self._conn.execute(
            "select id::text, display_symbol, currency, asset_class::text from public.assets "
            "where id = any(%s::uuid[])",
            (list(ids),),
        ).fetchall()
        return [
            AssetMeta(r["id"], r["display_symbol"], r["currency"], r["asset_class"]) for r in rows
        ]

    def prices(self, ids: Sequence[str], start: date) -> dict[str, list[tuple[date, float]]]:
        rows = self._conn.execute(
            "select asset_id::text, date, adj_close::float8 as p from public.prices_daily "
            "where asset_id = any(%s::uuid[]) and date >= %s and adj_close > 0 "
            "order by asset_id, date",
            (list(ids), start),
        ).fetchall()
        out: dict[str, list[tuple[date, float]]] = {i: [] for i in ids}
        for r in rows:
            out[r["asset_id"]].append((r["date"], r["p"]))
        return out

    def fx(self, start: date) -> list[tuple[date, float]]:
        rows = self._conn.execute(
            "select date, rate::float8 as r from public.fx_daily where pair = %s and date >= "
            "coalesce((select max(date) from public.fx_daily where pair = %s and date <= %s), %s) "
            "order by date",
            (FX_PAIR, FX_PAIR, start, start),
        ).fetchall()
        return [(r["date"], r["r"]) for r in rows]
