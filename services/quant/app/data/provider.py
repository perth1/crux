"""Price provider interface (PLAN.md §4.3 decision 3): yfinance today, swappable later."""

from collections.abc import Sequence
from datetime import date
from typing import Protocol

from app.data.models import PriceBar, Quote

FX_SYMBOL = "THB=X"
"""Provider symbol whose close is the USDTHB rate."""


class ProviderError(Exception):
    """The upstream data source failed after retries."""


class PriceProvider(Protocol):
    source: str

    def history(self, symbols: Sequence[str], start: date) -> dict[str, list[PriceBar]]:
        """Daily bars from `start` (inclusive) to the latest available, oldest first.

        Symbols with no data are absent from the result rather than raising.
        """
        ...

    def search(self, query: str, limit: int) -> list[Quote]: ...

    def quote(self, symbol: str) -> Quote | None:
        """The quote whose symbol matches exactly, or None."""
        ...
