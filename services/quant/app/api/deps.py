"""FastAPI dependencies for the provider and the ingest database (overridden in tests)."""

import logging
from collections.abc import Iterator
from functools import lru_cache
from typing import Annotated, Any

import psycopg
from fastapi import Depends

from app.core.config import Settings, get_settings
from app.core.errors import ApiError
from app.data.provider import PriceProvider
from app.data.yfinance_provider import YFinanceProvider
from app.ingest.repository import IngestRepository, PostgresRepository, connect
from app.ingest.service import IngestService
from app.quant.repository import MarketData, PostgresMarketData

log = logging.getLogger(__name__)


@lru_cache
def get_provider() -> PriceProvider:
    return YFinanceProvider()


def _open(settings: Settings) -> psycopg.Connection[Any]:
    if settings.database_url is None:
        raise ApiError(503, "INGEST_NOT_CONFIGURED", "DATABASE_URL is not set on the quant service")
    try:
        return connect(settings.database_url.get_secret_value())
    except psycopg.OperationalError as exc:
        # psycopg's message names host and user, never the password; the URL itself is not logged.
        log.error("database connection failed: %s", str(exc).splitlines()[0])
        raise ApiError(
            503, "DATABASE_UNAVAILABLE", "cannot reach the database; see service logs"
        ) from exc


def get_market_data(
    settings: Annotated[Settings, Depends(get_settings)],
) -> Iterator[MarketData]:
    conn = _open(settings)
    # BEGIN READ ONLY per transaction (not a session SET, which a transaction pooler would leak).
    conn.autocommit = False
    conn.read_only = True
    with conn:
        yield PostgresMarketData(conn)


def get_repository(
    settings: Annotated[Settings, Depends(get_settings)],
) -> Iterator[IngestRepository]:
    with _open(settings) as conn:
        yield PostgresRepository(conn)


def get_ingest_service(
    provider: Annotated[PriceProvider, Depends(get_provider)],
    repo: Annotated[IngestRepository, Depends(get_repository)],
) -> IngestService:
    return IngestService(provider, repo)
