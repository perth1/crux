# Crux — Multi-asset Portfolio & Allocation Manager

> *Find the crux of your portfolio.*

**Crux** is a web app for people in Thailand who hold several kinds of assets: Thai stocks, US stocks, gold, crypto and cash in baht and dollars.

- **Track:** record trades once. Crux works out holdings, average cost, P/L, dividends and daily portfolio value in THB.
- **Allocate:** set a target mix, see the drift, and size a rebalance.
- **Analyse:** optimize weights, measure risk (including a GARCH volatility forecast), run a Monte Carlo simulation, backtest rebalancing rules, and ask an AI assistant whose figures come only from those tools.

**Live demo:** <https://crux-umber-beta.vercel.app>. Press **"Try it now — no sign-up"** to get your own sample portfolio, built from three years of real prices. No sign-up needed; it is deleted after seven days.

> **ภาษาไทยโดยสรุป:** Crux คือเว็บแอปจัดการพอร์ตหลายสินทรัพย์ (หุ้นไทย หุ้นสหรัฐ ทองคำ คริปโต เงินสด) คิดเป็นเงินบาท
> บันทึกรายการซื้อขายแล้วระบบคำนวณยอดถือ ต้นทุน กำไร/ขาดทุน เงินปันผล และมูลค่าพอร์ตรายวันให้เอง ตั้งสัดส่วนเป้าหมายและคำนวณการปรับสัดส่วน
> มีเครื่องมือเชิงปริมาณ (Optimizer, ความเสี่ยง + พยากรณ์ความผันผวน GARCH, Monte Carlo, Backtest) และผู้ช่วย AI ที่ตอบจากตัวเลขของเครื่องมือเท่านั้น
> ทดลองใช้ได้ทันทีด้วยพอร์ตตัวอย่างจากราคาจริง หรือนำเข้าประวัติการซื้อขายจากไฟล์ CSV
> หน้าจอเป็นภาษาอังกฤษ ส่วนผู้ช่วย AI ตอบตามภาษาที่ถาม (ไทยหรืออังกฤษ) ระบบไม่ให้คำแนะนำซื้อ/ขาย/ถือหลักทรัพย์ — ทุกตัวเลขเป็นข้อมูลเพื่อการศึกษา

![Portfolio overview](docs/screenshots/overview.png)

---

## Contents

[Features](#features) · [Screenshots](#screenshots) · [Architecture](#architecture) · [Data model](#data-model) ·
[Design decisions](#design-decisions) · [Testing](#testing) · [Performance](#performance) · [Run locally](#run-locally) ·
[Deploy](#deploy) · [Limitations](#limitations)

## Features

### Portfolio tracking
- **Several portfolios per user.** Sign in with a magic link or Google (Supabase Auth). Row-level security keeps each user's data separate.
- **Transactions.** Buy, sell, deposit and withdraw, in THB or USD, with that day's USDTHB rate (or your own).
  - Cash is tracked per currency and is derived from the transactions, never typed in.
  - A trade that would oversell a holding, or take cash below zero at the end of any day, is refused, both in the form and in the database.
- **Automatic dividends.** Dividends are booked on the ex-date from the shares held that day, net of withholding tax (Thai 10%, US 15%).
- **Stock splits.** A trade is stored as entered. Shares bought before a split are converted when the ledger is read: a 10-for-1 split turns 10 shares into 100, at a tenth of the price.
- **Gold** is entered in baht-weight (บาททองคำ, 96.5%) or troy ounces and priced from COMEX gold in THB.
- **Holdings.** Weighted-average cost, realized and unrealized P/L, dividends received, and the allocation by asset class.
  - Daily portfolio snapshots feed the value chart.
- **CSV import and export.** Upload a file and every row is checked against the same rules as the form before anything is written:
  - Thai or English headers, `DD/MM/YYYY` dates in either era (CE or Buddhist), duplicates skipped.
  - The row that would oversell, or take cash below zero, is pointed out.
  - The import is applied in one transaction.
  - The export opens in Excel (UTF-8 BOM) and is protected against formula injection.

### Allocation
- **Targets and drift.** Set a target weight per asset class and a drift band; a drift table shows how far each class is from its target.
- **Rebalance calculator.** Choose a full rebalance or contribution-only. Each class amount is split across the positions you hold.
- **Class overrides.** Choose which class an asset counts toward, for example a gold ETF as gold or a bond ETF as bonds.

### Quant tools (Python service)
- **Optimizer.** Max Sharpe, min volatility, efficient risk or return, and HRP.
  - Per-asset and per-class bounds, Ledoit-Wolf covariance.
  - Shows the efficient frontier against the current portfolio, and scenarios can be saved.
- **Risk.**
  - **Historical figures:** CAGR, volatility, Sharpe, Sortino, max drawdown with recovery date, VaR and CVaR 95%, each asset's share of portfolio volatility, and a correlation heatmap.
  - **GARCH(1,1) volatility forecast (maximum likelihood on daily portfolio returns):**
    - Current versus long-run volatility, and the half-life of a shock.
    - Expected volatility over the next day, week, month, quarter, half year and year.
    - A chart of the fitted last year and the forecast path.
- **Monte Carlo.** Correlated GBM, or a bootstrap of real weeks, with monthly contributions and a seed for reproducibility. Shows a fan chart, a histogram, VaR/CVaR and the probability of a loss.
- **Rebalancing backtest.** Buy-and-hold, calendar rebalancing, or a drift band, with transaction costs. Shows equity curves, CAGR, volatility, Sharpe, drawdown, turnover and costs.

### AI assistant
- **Answers in the language you ask in (English or Thai), streaming.** Uses Gemini function calling over seven tools:
  - portfolio summary
  - risk
  - what-if allocation change
  - optimizer
  - Monte Carlo
  - backtest
  - glossary
- **Figures come only from the tools.** Tool results arrive already formatted. A checker flags any number or date in the answer that did not come from a tool or from the question.
- **No advice.** An output guard, in both English and Thai, replaces anything that reads as buy, sell or hold advice and appends the disclaimer in the answer's language after any analysis.
- **Evaluation and limits.** The evaluation set has 30 questions (20 Thai, 10 English; 8 of them bait for advice). The Thai set scored 20/20 with the earlier Thai prompt; with the bilingual prompt, the three launch-video questions (`pnpm --filter web eval:showcase`) score 3/3. Limits are 30 messages a day, or 5 for demo accounts.

### Getting started
- **Demo account.**
  - "Try it now" signs the visitor in anonymously and builds their own sample portfolio from three years of real prices and dividends. The demo user sees only their own copy, through the same RLS as everyone else.
  - A banner explains the seven-day lifetime. The account can be kept by confirming an email, and the data stays.
  - Expired demo users are purged by the nightly job.
- **Onboarding.** The first-portfolio screen offers a blank portfolio or the sample one. An empty portfolio shows three steps: record or import trades, set targets, use the tools.

Light and dark themes; an English UI (CSV import still accepts Thai headers and Buddhist-era dates); numbers with thousands separators and two decimals; colour contrast checked against WCAG AA in CI.

## Screenshots

| | |
|---|---|
| **Holdings**: cost, P/L, dividends, price date | **Allocation**: targets, drift, rebalance calculator |
| ![Holdings](docs/screenshots/holdings.png) | ![Allocation](docs/screenshots/allocation.png) |
| **Optimizer**: max Sharpe, frontier vs. current | **Risk**: metrics, GARCH forecast, correlation |
| ![Optimizer](docs/screenshots/optimizer.png) | ![Risk](docs/screenshots/risk.png) |
| **Backtest**: four rebalancing rules with costs | **CSV import**: every row checked before writing |
| ![Backtest](docs/screenshots/backtest.png) | ![CSV import](docs/screenshots/import.png) |
| **Transactions**: automatic dividends | **Dark theme** |
| ![Transactions](docs/screenshots/transactions.png) | ![Dark theme](docs/screenshots/overview-dark.png) |

The demo starts at the sign-in page ([screenshot](docs/screenshots/login.png)). All screenshots show the demo portfolio.

## Architecture

```mermaid
flowchart LR
    U[Browser] -->|HTTPS| W["Next.js 16 on Vercel<br/>UI + server actions + BFF"]
    W -->|"user JWT · RLS"| DB[("Supabase Postgres<br/>views · RPCs · RLS")]
    W -->|"magic link · Google · anonymous"| AUTH[Supabase Auth]
    W -->|"X-Internal-Key"| Q["FastAPI quant service<br/>on Railway (stateless)"]
    W -->|"function calling"| LLM[Gemini API]
    LLM -. "tool calls run in the web app" .-> W
    Q -->|"crux_ingest role:<br/>market data only"| DB
    CRON["GitHub Actions cron<br/>06:30 Bangkok"] -->|"/ingest/daily"| Q
    Q -->|yfinance| YF[(Yahoo Finance)]
```

| Part | Responsibility |
|---|---|
| **Next.js** (`apps/web`) | All UI. Reads and writes go through the Supabase client with the user's JWT, so RLS decides access. Server actions validate with Zod and the ledger rules, then write. The BFF checks the session and portfolio ownership, takes a quota unit and calls quant with the internal key. The assistant loop also runs here. |
| **Postgres** (`supabase/`) | The source of truth: transactions (holdings are never stored). Views value holdings in THB; security-definer RPCs rebuild snapshots, book dividends, build demo portfolios and count quotas. 12 migrations; RLS and column grants on every table. |
| **Quant service** (`services/quant`) | Stateless. Receives asset ids, weights and parameters, reads prices and FX itself, and returns numbers. Never sees user data. Also the ingest job: daily prices, dividends and splits, adjusted-close rebases, backfills, demo purge. |
| **GitHub Actions** | CI (web, quant, database) on every push; nightly ingest; manual backfills and repairs. |

### Request flow: running the optimizer

1. The user presses "Calculate". The server action checks the session, loads the holdings through RLS (someone else's portfolio is a 404), and calls `use_quota('quant')`.
2. `POST /v1/optimize` goes to quant with the asset ids, current weights and bounds.
3. Quant loads 5 years of closes and USDTHB and converts them to THB. It aligns the calendars of the different markets, resamples to weekly, builds Ledoit-Wolf covariance and solves with cvxpy (Clarabel, with SCS as fallback).
4. The web app formats every number through `lib/format` and renders the frontier. "Save scenario" stores the result in `analysis_runs`.

## Data model

```mermaid
erDiagram
    profiles ||--o{ portfolios : owns
    portfolios ||--o{ transactions : "has (source of truth)"
    portfolios ||--o{ target_allocations : has
    portfolios ||--o{ portfolio_snapshots : "daily value"
    portfolios ||--o{ analysis_runs : "saved scenarios"
    profiles ||--o{ asset_class_overrides : sets
    profiles ||--o{ ai_conversations : has
    ai_conversations ||--o{ ai_messages : "append-only"
    profiles ||--o{ usage_counters : quotas
    assets ||--o{ transactions : referenced_by
    assets ||--o{ prices_daily : "close + adj_close"
    assets ||--o{ dividends : has
    assets ||--o{ splits : has
```

`v_transaction_legs` turns every transaction into its asset and cash legs, with split-adjusted shares. `v_holdings` and `v_holdings_valued` sum the legs and value them at the latest close and FX rate. Amounts are `numeric(28,10)` throughout.

## Design decisions

| Decision | Why |
|---|---|
| **Transactions are the only stored truth.** Holdings, cash, cost and dividends are derived. | Editing or deleting a trade from months ago leaves every number correct, with no reconciliation job. The same rules run in TS for instant form feedback and in SQL views for the record. Tests check both against hand calculations. |
| **No floats for money.** `numeric` in Postgres, `decimal.js` in TS; amounts travel as strings. | Gold quantities have 7 decimal places, and FX makes rounding visible. Floats appear only in the quant service's statistics, where they belong. |
| **Ledger rules are checked over the whole timeline.** | A backdated sell that would oversell on its own date is refused even when the position is open today. The same goes for cash below zero at the end of any day. CSV import checks the whole file at once and binary-searches for the row that breaks a rule. |
| **RLS plus column grants plus security-definer RPCs.** | The browser uses the publishable key, and Postgres decides what it can see. Users cannot write derived columns (no column grant): `is_demo`, snapshot values, auto dividends. Multi-row operations such as targets, snapshots, demo build and quotas are single RPCs, so they apply all at once or not at all. |
| **Least-privilege ingest role.** | `crux_ingest` reads and writes market data (prices, FX, dividends, splits) and may call only the snapshot-refresh and demo-purge functions. It cannot read portfolios. The service-role key is used only to delete an account. |
| **Stored `close` and `adj_close`, with rebasing.** | `close` values holdings; `adj_close` feeds returns. Yahoo rescales all earlier adjusted closes when a dividend goes ex or a split happens. The daily job spots that and re-reads the asset's history instead of mixing two scales. |
| **Splits are adjusted when read, not by rewriting trades.** | The user's record stays as they typed it ("bought 10 NVDA at 1,200"). Shares are converted with splits after the trade date, so prices and dividends (already split-adjusted by Yahoo) line up. |
| **Quant is a separate stateless Python service.** | cvxpy, PyPortfolioOpt, SciPy and pandas are the right tools. Stateless means it can sleep when idle and scale by adding instances. It never touches user data, so a bug there cannot leak a portfolio. |
| **Price provider interface.** | yfinance is unofficial. Ingest goes through a `Provider` protocol (tests use a fake), so a paid source can replace it in one module. |
| **The LLM never computes.** | Every figure comes from a tool, already formatted. A guard rewrites advice-like output and an eval set checks it. The model receives only tool results and the question: no name, email or portfolio name. |
| **Quotas live in the database.** | `use_quota()` counts atomically in Postgres: assistant 30 a day (5 for demo accounts), quant 60 an hour. A request over the limit is refused and not counted. It works the same on every serverless instance, with no Redis. |
| **Anonymous demo accounts instead of one shared demo login.** | Visitors can add trades, import files and run every tool without seeing or breaking anyone else's data, and the RLS model has no exceptions. A nightly purge keeps the database small. |
| **Design tokens and type roles.** | Colours, spacing and type come from `tokens.css` (light and dark). CI checks WCAG AA contrast. Numbers use tabular figures and one formatting module. |

## Testing

| Suite | What | Count |
|---|---|---:|
| **Web unit** (Vitest) | Ledger engine (holdings, splits, gold, dividends), rules, CSV parsing and round trip, rebalance, optimizer and risk schemas, assistant tools, bilingual guard and loop, formatting | 297 |
| **Quant** (pytest + Hypothesis) | Optimizer properties (bounds, sums, feasibility against an LP oracle), risk metrics, GARCH parameter recovery, Monte Carlo, backtest, ingest (rebase, splits, dividends, purge), API contracts | 175 (+2 Postgres integration) |
| **Database** (pgTAP) | RLS isolation, column privileges, holdings valued against hand calculations, auto dividends, splits, snapshots, targets, quotas, demo build and purge | 187 |
| **Assistant eval** (live model, not in CI) | 30 questions (20 Thai, 10 English); no advice, figures traceable to tools, answer language, disclaimer, tool choice | 20 / 20 (Thai set, Thai prompt); 3 / 3 showcase (bilingual prompt) |

CI (`.github/workflows/ci.yml`) runs lint, typecheck, unit tests, the contrast check and build for web; ruff, mypy and pytest for quant; and pgTAP against a fresh local Supabase.

## Performance

These numbers come from a production build on one laptop (Apple M1), with the demo portfolio. The full method and caveats are in [docs/performance.md](docs/performance.md).

| Target | p50, 1 user | p95, 1 user | p95, 10 concurrent | Throughput (10 concurrent) |
|---|---:|---:|---:|---:|
| Portfolio overview page | 34 ms | 56 ms | 318 ms | 43.74 req/s |
| Holdings page | 28 ms | 42 ms | 241 ms | 59.04 req/s |
| `/v1/risk` (metrics + GARCH) | 103 ms | 125 ms | 2,007 ms | 9.25 req/s |
| `/v1/montecarlo` (10,000 paths) | 126 ms | 150 ms | 702 ms | 18.16 req/s |
| `/v1/optimize` (max Sharpe) | 89 ms | 104 ms | 1,319 ms | 10.52 req/s |

There were no errors in over 12,000 requests. Building a demo portfolio, with about 1,100 daily snapshots, takes about 400 ms.

The quant service is CPU-bound, so throughput scales with workers. Speeding up the GARCH likelihood (`lfilter` instead of a Python loop) cut a fit from 173 ms to 14 ms. Reproduce with `node scripts/loadtest.mjs`.

## Run locally

**Prerequisites:** Node 24 (`.nvmrc`) with pnpm via Corepack, [uv](https://docs.astral.sh/uv/), the [Supabase CLI](https://supabase.com/docs/guides/cli) and Docker.

```bash
pnpm install

# 1. database + auth (applies supabase/migrations; anonymous sign-ins are on in config.jsonc)
supabase start                # prints API URL and keys; magic-link emails: Mailpit http://127.0.0.1:54324

# 2. quant service
cd services/quant
cp .env.example .env          # INTERNAL_KEY (≥ 32 chars), DATABASE_URL (crux_ingest role, see .env.example)
uv sync
uv run uvicorn app.main:app --reload            # http://127.0.0.1:8000/health

# 3. prices for the seeded catalog (10 years), then dividends and splits
uv run python -m app.ingest backfill-all
uv run python -m app.ingest backfill-dividends
uv run python -m app.ingest rebase-adjusted

# 4. web (repo root, new terminal)
cp apps/web/.env.example apps/web/.env.local    # Supabase keys from `supabase status`; QUANT_INTERNAL_KEY = INTERNAL_KEY
pnpm dev                                        # http://localhost:3000 → "Try it now"
```

`GET /api/health` checks that the web app, Supabase and quant can reach each other. For the assistant, set `GEMINI_API_KEY` from [Google AI Studio](https://aistudio.google.com). `GEMINI_MODEL` is optional and defaults to `gemini-3.5-flash-lite`. On the free tier Google may use prompts to improve its products, which is why only tool results are sent.

### Checks (same as CI)

```bash
pnpm lint && pnpm typecheck && pnpm test && pnpm build
pnpm --filter web check:contrast
supabase test db
cd services/quant && uv run ruff check . && uv run ruff format --check . && uv run mypy app tests && uv run pytest
pnpm --filter web eval:assistant        # live model, spends free-tier quota; not in CI
```

## Deploy

| Piece | Where | Notes |
|---|---|---|
| Web | Vercel (`apps/web`) | Env: Supabase URL and publishable key, service-role key (account deletion only), `QUANT_URL`, `QUANT_INTERNAL_KEY`, `GEMINI_API_KEY` |
| Database | Supabase | `supabase db push`. In the dashboard: enable **Anonymous sign-ins** (Authentication → Sign In / Providers) and set the `crux_ingest` password in the SQL editor |
| Quant | Railway (`services/quant/Dockerfile`, `railway.json`) | Env: `INTERNAL_KEY`, `DATABASE_URL` (crux_ingest) |
| Jobs | GitHub Actions `ingest.yml` | Secrets `QUANT_URL`, `QUANT_INTERNAL_KEY`. Nightly `daily` (prices, dividends, splits, rebase when needed, demo purge); manual `backfill-all`, `backfill-dividends`, `rebase-adjusted` |

The services fit the free tiers: Vercel Hobby, Supabase Free, Railway (which sleeps when idle) and the Gemini free tier.

## Limitations

- Daily closes only, from Yahoo Finance (unofficial). Thai stock prices can lag a day, and the app shows each price's date.
- THB is the only base currency; cash is held only in THB and USD. Bonds count as a class for allocation, but there is no bond-specific maths.
- Taxes beyond dividend withholding, corporate actions other than cash dividends and splits (rights issues, spin-offs), and intraday data are out of scope.
- Quant results are statistics on past prices. The optimizer and the forecasts are sensitive to the lookback window and assume it is representative.

## Repository layout

```
apps/web/            Next.js app: app/ routes, components/, lib/ (ledger, csv, risk, assistant…), tests/
services/quant/      FastAPI: app/api (endpoints), app/quant (optimizer, risk, garch, montecarlo, backtest), app/ingest
supabase/            migrations/, tests/database (pgTAP), seed.sql, config.jsonc
scripts/loadtest.mjs load test used for docs/performance.md
docs/                screenshots, performance
PLAN.md              spec and phase-by-phase roadmap with what was built
```

---

> การวิเคราะห์นี้เป็นเพียงการรวบรวมข้อมูลเพื่อการศึกษาเท่านั้น ไม่ใช่คำชี้ชวนในการลงทุน ผู้ลงทุนควรศึกษาข้อมูลเพิ่มเติมก่อนตัดสินใจ
>
> Crux does not give buy, sell or hold recommendations. It uses public data sources only.
