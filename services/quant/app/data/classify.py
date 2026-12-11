"""Map a provider quote to an asset class and pricing currency, or reject it.

Only what the app can value in THB is accepted: SET listings (THB), US-listed stocks and ETFs (USD)
and crypto quoted in USD. Gold is a single seeded asset (GC=F, stored in THB) and never added here.
"""

import re

from app.data.models import AssetSpec, Quote

US_EXCHANGES = frozenset({"NMS", "NGM", "NCM", "NYQ", "ASE", "PCX", "BTS"})
_US_SYMBOL = re.compile(r"[A-Z]{1,5}(-[A-Z])?")
_TH_SYMBOL = re.compile(r"[A-Z0-9&]{1,12}(-[A-Z]{1,2})?\.BK")
_CRYPTO_SYMBOL = re.compile(r"[A-Z0-9]{1,15}-USD")
_EQUITY_TYPES = frozenset({"EQUITY", "ETF"})


def _clean_name(name: str, fallback: str) -> str:
    cleaned = " ".join(name.split())
    return (cleaned or fallback)[:200]


def classify(quote: Quote) -> AssetSpec | None:
    symbol = quote.symbol.strip().upper()
    quote_type = (quote.quote_type or "").upper()
    exchange = (quote.exchange or "").upper() or None

    if quote_type in _EQUITY_TYPES and _TH_SYMBOL.fullmatch(symbol):
        return AssetSpec(
            provider_symbol=symbol,
            display_symbol=symbol.removesuffix(".BK"),
            name=_clean_name(quote.name, symbol),
            asset_class="th_equity",
            currency="THB",
            exchange=exchange or "SET",
        )

    if quote_type == "CRYPTOCURRENCY" and _CRYPTO_SYMBOL.fullmatch(symbol):
        return AssetSpec(
            provider_symbol=symbol,
            display_symbol=symbol.removesuffix("-USD"),
            name=_clean_name(quote.name.removesuffix(" USD"), symbol),
            asset_class="crypto",
            currency="USD",
            exchange=exchange,
        )

    if quote_type in _EQUITY_TYPES and exchange in US_EXCHANGES and _US_SYMBOL.fullmatch(symbol):
        return AssetSpec(
            provider_symbol=symbol,
            display_symbol=symbol.replace("-", "."),  # BRK-B → BRK.B
            name=_clean_name(quote.name, symbol),
            asset_class="us_equity",
            currency="USD",
            exchange=exchange,
        )

    return None
