# Crux — Multi-asset Portfolio & Allocation Manager

> *Find the crux of your portfolio.*

Crux is a web app for tracking a multi-asset portfolio (Thai stocks, US stocks, gold, crypto, cash) in THB.
It includes quant tools (optimizer, rebalancing backtest, Monte Carlo risk) and an AI assistant.
See [PLAN.md](PLAN.md) for the full spec and roadmap.

> Status: **Phase 7 done — AI assistant**. Next: Phase 8 (polish, CSV import, demo account).
> The full README (architecture, design decisions, screenshots) comes in Phase 8.

## What works now

- Multiple portfolios per user (Supabase Auth: magic link + Google), isolated by row-level security
- Transactions: buy / sell / deposit / withdraw in THB or USD; cash per currency is derived and can't go negative;
  dividends are booked automatically on the ex-date (Thai 10% / US 15% withholding)
- Prices, dividends and USDTHB from Yahoo Finance, ingested daily by GitHub Actions through the quant service
- Holdings with weighted-average cost and realized / unrealized P/L in THB, allocation by asset class,
  daily portfolio value snapshots and chart
- Target allocation per asset class with a drift band, drift table, and a rebalance calculator
  (full rebalance or contribution-only) that splits each class amount across the positions held
- Choose which class an asset counts toward (e.g. a gold ETF as gold, a bond ETF as bonds) for allocation
- Optimizer: max Sharpe, min volatility, efficient risk/return and HRP on the assets held, with per-asset and
  per-class weight bounds; efficient frontier chart against the current portfolio; save and reopen scenarios
- Risk: historical CAGR, volatility, Sharpe, Sortino, max drawdown, VaR/CVaR 95%, each asset's share of the
  portfolio's volatility and a correlation heatmap; Monte Carlo of the portfolio value (correlated GBM or
  bootstrap of real weeks, monthly contributions, reproducible by seed) with a fan chart and a histogram
- Rebalancing backtest: the target mix (or the current one) held with no rebalancing, on a calendar or when it
  drifts past a band, with transaction costs; equity curves and a table of return, risk, turnover and cost
- AI assistant (Thai, streaming): Gemini function calling over seven tools (portfolio summary, risk metrics,
  what-if allocation change, optimizer, Monte Carlo, backtest, glossary). Figures come only from the tools,
  already formatted; an output check replaces buy/sell/hold advice and appends the disclaimer after analysis.
  Conversations are stored per user; 30 messages a day per user, quant tools 60 requests an hour

## Structure

| Path | What |
|---|---|
| `apps/web` | Next.js 16 (App Router) + Tailwind v4 + shadcn/ui: UI and BFF (`/api/*`) |
| `services/quant` | FastAPI quant service (Python 3.12, uv) |
| `supabase` | Postgres migrations + seed (Supabase CLI) |
| `.github/workflows` | CI |

## Prerequisites

- Node 24 (`.nvmrc`) + pnpm via Corepack (`corepack enable pnpm`)
- [uv](https://docs.astral.sh/uv/)
- [Supabase CLI](https://supabase.com/docs/guides/cli) + Docker (for the local database)

## Run locally

Requires Docker Desktop for the local Supabase stack.

```bash
pnpm install

# database + auth (local Supabase stack, applies supabase/migrations)
supabase start                # prints API URL, anon key, service_role key
                              # magic-link emails: Mailpit at http://127.0.0.1:54324

# quant service
cd services/quant
cp .env.example .env          # set INTERNAL_KEY (≥ 32 chars) and DATABASE_URL (crux_ingest role, see .env.example)
uv sync
uv run uvicorn app.main:app --reload       # http://127.0.0.1:8000/health

# web (new terminal, repo root)
cp apps/web/.env.example apps/web/.env.local   # Supabase keys from `supabase status`;
                                                # QUANT_INTERNAL_KEY = INTERNAL_KEY above
pnpm dev                                        # http://localhost:3000
```

`GET /api/health` on the web app checks that the web app, Supabase and the quant service can all reach each other.

Load prices into the local database (seeded catalog, 10 years, then dividends):

```bash
cd services/quant
uv run python -m app.ingest backfill-all
uv run python -m app.ingest backfill-dividends
uv run python -m app.ingest daily           # what the 06:30 cron runs
```

The daily run re-reads 10 days, but Yahoo rescales every earlier adjusted close when a dividend
goes ex. When the daily run sees that (a new dividend, or a moved adjustment factor), it re-reads
that asset's full history and rewrites `adj_close` only (`close`, which values holdings, is kept).
History stored before this check existed can be repaired once with
`uv run python -m app.ingest rebase-adjusted`, or the `rebase-adjusted` option of the Ingest workflow.

## AI assistant

Set `GEMINI_API_KEY` (from [Google AI Studio](https://aistudio.google.com)) in `apps/web/.env.local`;
`GEMINI_MODEL` is optional (default `gemini-3.5-flash-lite`, whose free tier allows more requests per day than Flash).
On the free tier Google may use prompts to improve its products, so the assistant sends only what the tools
return (no name, email or portfolio name), and the page says so.

The eval set (20 questions, 5 of them baiting for advice) runs the real model against a fixed portfolio. It is
not part of CI (it spends free-tier quota); run it after changing the prompt or the tools:

```bash
pnpm --filter web eval:assistant    # transcripts: apps/web/tests/eval/last-run.json
```

## Database tests

```bash
supabase test db              # pgTAP: RLS, holdings valued against hand calculations, auto dividends, targets, class overrides, assistant + quotas
```

## Checks (same as CI)

```bash
pnpm lint && pnpm typecheck && pnpm test && pnpm build
pnpm --filter web check:contrast
cd services/quant && uv run ruff check . && uv run ruff format --check . && uv run mypy app tests && uv run pytest
```

---

> การวิเคราะห์นี้เป็นเพียงการรวบรวมข้อมูลเพื่อการศึกษาเท่านั้น ไม่ใช่คำชี้ชวนในการลงทุน ผู้ลงทุนควรศึกษาข้อมูลเพิ่มเติมก่อนตัดสินใจ
