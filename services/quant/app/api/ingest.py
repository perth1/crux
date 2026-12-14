"""Ingest endpoints: the daily cron, the one-off catalog backfill and on-demand asset adds."""

from dataclasses import asdict
from typing import Annotated

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel, Field

from app.api.deps import get_ingest_service
from app.core.errors import ApiError
from app.core.security import require_internal_key
from app.data.models import Asset
from app.data.provider import ProviderError
from app.ingest.service import (
    AssetNotFoundError,
    IngestReport,
    IngestService,
    UnsupportedAssetError,
)

router = APIRouter(prefix="/ingest", tags=["ingest"], dependencies=[Depends(require_internal_key)])

Service = Annotated[IngestService, Depends(get_ingest_service)]


class ReportOut(BaseModel):
    assets: int
    prices: int
    dividends: int
    fx: int
    snapshots: int
    failed: list[str]
    remaining: int
    rebased: int = 0
    splits: int = 0
    purged: int = 0


class AssetOut(BaseModel):
    id: str
    provider_symbol: str
    display_symbol: str
    name: str
    asset_class: str
    currency: str
    exchange: str | None
    backfilled_from: str | None
    dividends_from: str | None


class BackfillIn(BaseModel):
    symbol: str = Field(min_length=1, max_length=32, pattern=r"^[A-Za-z0-9.\-=&^]+$")


class BackfillOut(BaseModel):
    asset: AssetOut
    report: ReportOut


def _report(r: IngestReport) -> ReportOut:
    return ReportOut(**asdict(r))


def asset_out(a: Asset) -> AssetOut:
    data = asdict(a)
    data["backfilled_from"] = a.backfilled_from.isoformat() if a.backfilled_from else None
    data["dividends_from"] = a.dividends_from.isoformat() if a.dividends_from else None
    return AssetOut(**data)


def _provider_failed(exc: ProviderError) -> ApiError:
    return ApiError(502, "PROVIDER_ERROR", str(exc))


@router.post("/daily", response_model=ReportOut)
def daily(service: Service) -> ReportOut:
    """Cron entry (GitHub Actions, 06:30 Bangkok): the last 10 days of every active asset + FX."""
    try:
        return _report(service.daily())
    except ProviderError as exc:
        raise _provider_failed(exc) from exc


@router.post("/backfill-all", response_model=ReportOut)
def backfill_all(service: Service, limit: Annotated[int, Query(ge=1, le=50)] = 15) -> ReportOut:
    """Backfill 10 years for up to `limit` assets without history; repeat while remaining > 0."""
    try:
        return _report(service.backfill_pending(limit))
    except ProviderError as exc:
        raise _provider_failed(exc) from exc


@router.post("/backfill-dividends", response_model=ReportOut)
def backfill_dividends(
    service: Service, limit: Annotated[int, Query(ge=1, le=50)] = 25
) -> ReportOut:
    """10 years of dividends for up to `limit` unchecked equities; repeat while remaining > 0."""
    try:
        return _report(service.backfill_dividends_pending(limit))
    except ProviderError as exc:
        raise _provider_failed(exc) from exc


@router.post("/rebase-adjusted", response_model=ReportOut)
def rebase_adjusted(
    service: Service,
    limit: Annotated[int, Query(ge=1, le=50)] = 15,
    offset: Annotated[int, Query(ge=0, le=100_000)] = 0,
) -> ReportOut:
    """One-off repair: re-read the full adj_close history of equities `offset`..`offset+limit`.

    For history stored before the daily job detected Yahoo's rescaling; repeat with
    offset + limit while remaining > 0.
    """
    try:
        return _report(service.rebase_all(limit, offset))
    except ProviderError as exc:
        raise _provider_failed(exc) from exc


@router.post("/backfill", response_model=BackfillOut)
def backfill(body: BackfillIn, service: Service) -> BackfillOut:
    """Add a symbol to the catalog (if new) and backfill its history. Idempotent."""
    try:
        asset, report = service.add(body.symbol)
    except AssetNotFoundError as exc:
        raise ApiError(404, "ASSET_NOT_FOUND", f"no quote for {exc}") from exc
    except UnsupportedAssetError as exc:
        raise ApiError(
            422, "UNSUPPORTED_ASSET", f"{exc} is not a SET, US-listed or USD crypto asset"
        ) from exc
    except ProviderError as exc:
        raise _provider_failed(exc) from exc
    return BackfillOut(asset=asset_out(asset), report=_report(report))
