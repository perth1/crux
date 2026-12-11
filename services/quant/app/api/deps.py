"""FastAPI dependencies for the provider and the ingest database (overridden in tests)."""

from collections.abc import Iterator
from functools import lru_cache
from typing import Annotated

from fastapi import Depends

from app.core.config import Settings, get_settings
from app.core.errors import ApiError
from app.data.provider import PriceProvider
from app.data.yfinance_provider import YFinanceProvider
from app.ingest.repository import IngestRepository, PostgresRepository, connect
from app.ingest.service import IngestService


@lru_cache
def get_provider() -> PriceProvider:
    return YFinanceProvider()


def get_repository(
    settings: Annotated[Settings, Depends(get_settings)],
) -> Iterator[IngestRepository]:
    if settings.database_url is None:
        raise ApiError(503, "INGEST_NOT_CONFIGURED", "DATABASE_URL is not set on the quant service")
    with connect(settings.database_url.get_secret_value()) as conn:
        yield PostgresRepository(conn)


def get_ingest_service(
    provider: Annotated[PriceProvider, Depends(get_provider)],
    repo: Annotated[IngestRepository, Depends(get_repository)],
) -> IngestService:
    return IngestService(provider, repo)
