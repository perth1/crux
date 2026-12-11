import pytest

from app.data.classify import classify
from app.data.models import Quote


@pytest.mark.parametrize(
    ("quote", "expected"),
    [
        (Quote("KBANK.BK", "Kasikornbank", "SET", "EQUITY"), ("KBANK", "th_equity", "THB")),
        (
            Quote("kbank-r.bk", "Kasikornbank NVDR", "SET", "EQUITY"),
            ("KBANK-R", "th_equity", "THB"),
        ),
        (Quote("NVDA", "NVIDIA Corporation", "NMS", "EQUITY"), ("NVDA", "us_equity", "USD")),
        (Quote("QQQ", "Invesco QQQ Trust", "NGM", "ETF"), ("QQQ", "us_equity", "USD")),
        (Quote("BRK-B", "Berkshire Hathaway", "NYQ", "EQUITY"), ("BRK.B", "us_equity", "USD")),
        (Quote("SOL-USD", "Solana USD", "CCC", "CRYPTOCURRENCY"), ("SOL", "crypto", "USD")),
    ],
)
def test_supported_quotes(quote: Quote, expected: tuple[str, str, str]) -> None:
    spec = classify(quote)
    assert spec is not None
    assert (spec.display_symbol, spec.asset_class, spec.currency) == expected


@pytest.mark.parametrize(
    "quote",
    [
        Quote("NVDA.TO", "NVIDIA CDR", "TOR", "EQUITY"),  # Toronto: CAD
        Quote("SNVDA=F", "NVIDIA single stock future", "CME", "FUTURE"),
        Quote("279570.KS", "K Bank", "KSC", "EQUITY"),  # Korea: KRW
        Quote("BTC-EUR", "Bitcoin EUR", "CCC", "CRYPTOCURRENCY"),
        Quote("GC=F", "Gold", "CMX", "FUTURE"),  # seeded once, never added through search
        Quote("ABCDEF", "OTC thing", "PNK", "EQUITY"),
    ],
)
def test_unsupported_quotes(quote: Quote) -> None:
    assert classify(quote) is None


def test_names_are_cleaned() -> None:
    spec = classify(Quote("SOL-USD", "  Solana   USD", "CCC", "CRYPTOCURRENCY"))
    assert spec is not None and spec.name == "Solana"
    spec = classify(Quote("AAPL", "", "NMS", "EQUITY"))
    assert spec is not None and spec.name == "AAPL"
