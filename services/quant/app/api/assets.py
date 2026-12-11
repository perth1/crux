"""Asset search against the provider, for symbols the catalog does not have yet."""

from dataclasses import asdict
from typing import Annotated

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field

from app.api.deps import get_provider
from app.core.errors import ApiError
from app.core.security import require_internal_key
from app.data.classify import classify
from app.data.provider import PriceProvider, ProviderError

router = APIRouter(
    prefix="/v1/assets", tags=["assets"], dependencies=[Depends(require_internal_key)]
)


class SearchIn(BaseModel):
    q: str = Field(min_length=1, max_length=50)
    limit: int = Field(default=10, ge=1, le=20)


class AssetHit(BaseModel):
    provider_symbol: str
    display_symbol: str
    name: str
    asset_class: str
    currency: str
    exchange: str | None


class SearchOut(BaseModel):
    results: list[AssetHit]


@router.post("/search", response_model=SearchOut)
def search(body: SearchIn, provider: Annotated[PriceProvider, Depends(get_provider)]) -> SearchOut:
    """Provider hits the app can hold (SET, US-listed, USD crypto); everything else is dropped."""
    try:
        quotes = provider.search(body.q.strip(), body.limit)
    except ProviderError as exc:
        raise ApiError(502, "PROVIDER_ERROR", str(exc)) from exc
    seen: set[str] = set()
    hits: list[AssetHit] = []
    for quote in quotes:
        spec = classify(quote)
        if spec is None or spec.provider_symbol in seen:
            continue
        seen.add(spec.provider_symbol)
        hits.append(AssetHit(**asdict(spec)))
    return SearchOut(results=hits)
