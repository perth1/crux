# Performance / load test

Measured on 2026-12-14 with [`scripts/loadtest.mjs`](../scripts/loadtest.mjs) (Node, no dependencies).

**Setup:** one Apple M1 laptop (8 cores, 8 GB) runs everything: the Next.js production build (`next build && next start`), the quant service (one uvicorn worker, as deployed), and the local Supabase stack in Docker.

**Data:** the demo portfolio. It has 9 assets plus cash, 14 transactions, about 1,100 daily snapshots and 10 years of prices.

**Method:** each target was driven for 20 s (concurrency 10) or 10 s (concurrency 1). One warm-up request was sent first and not counted. Pages were requested with the session cookie and fully server-rendered (no client JS). A redirect to login would have counted as an error.

Cloud numbers will differ: Vercel functions, Supabase and Railway sit in different regions, so each database round trip costs more. What these numbers show is where the time goes and how the pieces scale relative to each other.

## One user at a time (concurrency 1)

| Target | p50 (ms) | p95 (ms) | p99 (ms) | Errors |
|---|---:|---:|---:|---:|
| GET /api/health | 3 | 8 | 21 | 0 |
| page: portfolio overview | 34 | 56 | 98 | 0 |
| page: holdings | 28 | 42 | 57 | 0 |
| page: transactions | 33 | 54 | 92 | 0 |
| quant: /v1/risk (metrics + GARCH) | 103 | 125 | 182 | 0 |
| quant: /v1/montecarlo, 10,000 paths, 1 year | 126 | 150 | 225 | 0 |
| quant: /v1/optimize, max Sharpe | 89 | 104 | 136 | 0 |

## Ten concurrent users (concurrency 10)

| Target | Requests | Req/s | p50 (ms) | p95 (ms) | p99 (ms) | Errors |
|---|---:|---:|---:|---:|---:|---:|
| GET /api/health | 8,512 | 425.89 | 18 | 49 | 115 | 0 |
| page: portfolio overview | 870 | 43.74 | 207 | 318 | 592 | 0 |
| page: holdings | 1,180 | 59.04 | 160 | 241 | 269 | 0 |
| page: transactions | 850 | 42.54 | 225 | 307 | 357 | 0 |
| quant: /v1/risk (metrics + GARCH) | 189 | 9.25 | 977 | 2,007 | 2,167 | 0 |
| quant: /v1/montecarlo, 10,000 paths | 366 | 18.16 | 539 | 702 | 835 | 0 |
| quant: /v1/optimize, max Sharpe | 214 | 10.52 | 884 | 1,319 | 1,785 | 0 |

Building a demo portfolio (`create_demo_portfolio()`: 14 trades, auto dividends, about 1,100 snapshots) takes about 400 ms.

## Reading the numbers

- **Pages stay under 60 ms p95 for a single user.** Holdings, P/L and cash are computed in Postgres views. A page needs only a handful of queries, and the shell is prerendered (Partial Prerendering), so only the data streams in.
- **The quant service is CPU-bound and single-process.** Throughput is roughly 1 / (CPU time per request): about 9 req/s for `/v1/risk`. With 10 clients waiting on one worker, latency grows to about 1 s. Adding workers or instances scales this linearly because the service is stateless. In the app, each user is also limited to 60 quant requests an hour.
- **The risk, optimizer and backtest pages** take their page time plus the quant call above. They are not in the tables because each user may make only 60 quant requests an hour (`use_quota()` in Postgres). A single test user hits that limit within seconds, and after that the page shows the quota message instead of calling quant. The quant endpoints are therefore measured directly.
- **GARCH used to be the slowest part of `/v1/risk`.** Running the variance recursion through `scipy.signal.lfilter` instead of a Python loop cut a fit from 173 ms to 14 ms, with identical estimates. That roughly doubled `/v1/risk` throughput (5.3 to 9.3 req/s).

## Reproduce

```bash
pnpm build && pnpm --filter web start                     # production build on :3000
cd services/quant && uv run uvicorn app.main:app          # :8000, INTERNAL_KEY set
SUPABASE_URL=http://127.0.0.1:54321 SUPABASE_KEY=<publishable key from `supabase status`> \
WEB_URL=http://localhost:3000 QUANT_URL=http://127.0.0.1:8000 QUANT_KEY=<INTERNAL_KEY> \
node scripts/loadtest.mjs --concurrency 10 --duration 20
```

The script needs anonymous sign-ins, which are on in `supabase/config.jsonc`. Leave `QUANT_KEY` empty to test only the web app.
