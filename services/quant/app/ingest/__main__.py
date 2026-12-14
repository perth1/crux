"""Run the ingest job without the HTTP layer.

    uv run python -m app.ingest daily
    uv run python -m app.ingest backfill-all
    uv run python -m app.ingest backfill-dividends
    uv run python -m app.ingest rebase-adjusted
    uv run python -m app.ingest add PTT.BK

Reads DATABASE_URL (the crux_ingest role) from the environment or .env, like the service.
"""

import argparse
import json
import sys
from dataclasses import asdict

from app.core.config import get_settings
from app.data.yfinance_provider import YFinanceProvider
from app.ingest.repository import PostgresRepository, connect
from app.ingest.service import IngestReport, IngestService


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="python -m app.ingest")
    sub = parser.add_subparsers(dest="command", required=True)
    sub.add_parser("daily", help="last 10 days of every active asset + USDTHB")
    sub.add_parser("backfill-all", help="10 years for every asset without history")
    sub.add_parser("backfill-dividends", help="10 years of dividends for equities never checked")
    sub.add_parser("rebase-adjusted", help="re-read the full adj_close history of every equity")
    add = sub.add_parser("add", help="add one symbol to the catalog and backfill it")
    add.add_argument("symbol")
    args = parser.parse_args(argv)

    settings = get_settings()
    if settings.database_url is None:
        print("DATABASE_URL is not set", file=sys.stderr)
        return 2

    with connect(settings.database_url.get_secret_value()) as conn:
        service = IngestService(YFinanceProvider(), PostgresRepository(conn))
        if args.command == "daily":
            out: dict[str, object] = asdict(service.daily())
        elif args.command in ("backfill-all", "backfill-dividends"):
            step = (
                service.backfill_pending
                if args.command == "backfill-all"
                else service.backfill_dividends_pending
            )
            total = IngestReport()
            while True:
                round_ = step(15)
                total.merge(round_)
                total.remaining = round_.remaining
                if round_.remaining == 0 or round_.assets == 0:
                    break
            out = asdict(total)
        elif args.command == "rebase-adjusted":
            total, offset = IngestReport(), 0
            while True:
                round_ = service.rebase_all(15, offset)
                total.merge(round_)
                offset += 15
                if round_.remaining == 0:
                    break
            out = asdict(total)
        else:
            asset, report = service.add(args.symbol)
            out = {"asset": asdict(asset), "report": asdict(report)}

    print(json.dumps(out, default=str, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
