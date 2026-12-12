"""PostgresRepository against a real database as the crux_ingest role.

Runs only when TEST_DATABASE_URL is set, e.g. against the local Supabase stack:
    TEST_DATABASE_URL=postgresql://crux_ingest:crux-ingest-local-only@127.0.0.1:54322/postgres \
        uv run pytest tests/test_repository_pg.py
Everything happens inside one transaction that is rolled back.
"""

import os
from collections.abc import Iterator
from datetime import date
from decimal import Decimal
from typing import Any

import psycopg
import pytest
from psycopg.rows import dict_row

from app.data.models import AssetSpec, PriceBar
from app.ingest.repository import PostgresRepository

URL = os.environ.get("TEST_DATABASE_URL")
pytestmark = pytest.mark.skipif(not URL, reason="TEST_DATABASE_URL not set")


@pytest.fixture
def conn() -> Iterator[psycopg.Connection[dict[str, Any]]]:
    assert URL
    with psycopg.connect(URL, row_factory=dict_row, prepare_threshold=None) as c:
        yield c
        c.rollback()


def test_ingest_role_round_trip(conn: psycopg.Connection[dict[str, Any]]) -> None:
    repo = PostgresRepository(conn)
    spec = AssetSpec("ZZTEST.BK", "ZZTEST", "Test Co", "th_equity", "THB", "SET")

    created = repo.insert_asset(spec)
    assert repo.insert_asset(spec).id == created.id  # idempotent
    assert created.backfilled_from is None

    bars = [
        PriceBar(date(2026, 12, 10), Decimal("10.1"), Decimal("10.1")),
        PriceBar(date(2026, 12, 11), Decimal("10.2"), Decimal("10.2")),
    ]
    assert repo.upsert_prices(created.id, bars, "test") == 2
    repo.upsert_prices(
        created.id, [PriceBar(date(2026, 12, 11), Decimal("10.3"), Decimal("10.3"))], "test"
    )
    row = conn.execute(
        "select close from public.prices_daily where asset_id = %s and date = '2026-12-11'",
        (created.id,),
    ).fetchone()
    assert row and row["close"] == Decimal("10.3")

    repo.mark_backfilled(created.id, date(2026, 12, 11))
    repo.mark_backfilled(created.id, date(2026, 12, 10))
    repo.mark_backfilled(created.id, date(2026, 12, 11))  # never moves forward
    fetched = repo.get_asset("ZZTEST.BK")
    assert fetched and fetched.backfilled_from == date(2026, 12, 10)

    assert repo.upsert_dividends(created.id, [(date(2026, 12, 10), Decimal("0.5"))], "test") == 1
    repo.upsert_dividends(created.id, [(date(2026, 12, 10), Decimal("0.55"))], "test")
    div = conn.execute(
        "select amount from public.dividends where asset_id = %s", (created.id,)
    ).fetchone()
    assert div and div["amount"] == Decimal("0.55")
    repo.mark_dividends_from(created.id, date(2026, 12, 10))
    fetched = repo.get_asset("ZZTEST.BK")
    assert fetched and fetched.dividends_from == date(2026, 12, 10)
    assert created.id not in {a.id for a in repo.list_assets(only_without_dividends=True)}

    # A pair no real ingest writes, so existing local data cannot interfere.
    repo.upsert_fx(
        "ZZZTHB", [(date(2026, 12, 1), Decimal("34")), (date(2026, 12, 8), Decimal("33.5"))]
    )
    rates = repo.fx_rates("ZZZTHB", date(2026, 12, 5))
    assert rates[0] == (date(2026, 12, 1), Decimal("34.00000000"))

    assert repo.refresh_snapshots_since(date(2026, 12, 1)) >= 0
    assert repo.refresh_snapshots_for_asset(created.id) == 0


def test_ingest_role_cannot_read_user_data(conn: psycopg.Connection[dict[str, Any]]) -> None:
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        conn.execute("select count(*) from public.transactions")
