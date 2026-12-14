"""Plain data shapes shared by the price provider, the classifier and the ingest job."""

from dataclasses import dataclass
from datetime import date
from decimal import Decimal
from typing import Literal

AssetClass = Literal["th_equity", "us_equity", "gold", "crypto", "cash"]
Currency = Literal["THB", "USD"]

FX_PAIR = "USDTHB"
"""The only FX pair the app needs: every non-THB asset is priced in USD."""


@dataclass(frozen=True, slots=True)
class PriceBar:
    date: date
    close: Decimal
    adj_close: Decimal
    dividend: Decimal | None = None
    """Cash dividend per share going ex on this date (asset currency, before tax), if any."""
    split: tuple[int, int] | None = None
    """Stock split going ex on this date as (new shares, old shares): 10-for-1 is (10, 1)."""


@dataclass(frozen=True, slots=True)
class Quote:
    """One search hit from the provider, before classification."""

    symbol: str
    name: str
    exchange: str | None
    quote_type: str | None


@dataclass(frozen=True, slots=True)
class AssetSpec:
    """A quote the app can hold: mapped to an asset class and a pricing currency."""

    provider_symbol: str
    display_symbol: str
    name: str
    asset_class: AssetClass
    currency: Currency
    exchange: str | None


@dataclass(frozen=True, slots=True)
class Asset:
    """A row of public.assets."""

    id: str
    provider_symbol: str
    display_symbol: str
    name: str
    asset_class: AssetClass
    currency: Currency
    exchange: str | None
    backfilled_from: date | None
    dividends_from: date | None = None
    """First date the dividend history was fetched from; None = never."""
