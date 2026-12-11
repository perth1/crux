# Crux — Multi-asset Portfolio & Allocation Manager

> *Find the crux of your portfolio.*

Crux is a web app for tracking a multi-asset portfolio (Thai stocks, US stocks, gold, crypto, cash) in THB.
It includes quant tools (optimizer, rebalancing backtest, Monte Carlo risk) and an AI assistant.
See [PLAN.md](PLAN.md) for the full spec and roadmap.

> Status: **Phase 0 — Setup**. The full README (architecture, design decisions, screenshots) comes in Phase 8.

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
cp .env.example .env          # set INTERNAL_KEY (≥ 32 chars)
uv sync
uv run uvicorn app.main:app --reload       # http://127.0.0.1:8000/health

# web (new terminal, repo root)
cp apps/web/.env.example apps/web/.env.local   # Supabase keys from `supabase status`;
                                                # QUANT_INTERNAL_KEY = INTERNAL_KEY above
pnpm dev                                        # http://localhost:3000
```

`GET /api/health` on the web app checks that the web app, Supabase and the quant service can all reach each other.

## Database tests

```bash
supabase test db              # pgTAP: RLS isolation between users (supabase/tests/database)
```

## Checks (same as CI)

```bash
pnpm lint && pnpm typecheck && pnpm test && pnpm build
pnpm --filter web check:contrast
cd services/quant && uv run ruff check . && uv run ruff format --check . && uv run mypy app tests && uv run pytest
```

---

> การวิเคราะห์นี้เป็นเพียงการรวบรวมข้อมูลเพื่อการศึกษาเท่านั้น ไม่ใช่คำชี้ชวนในการลงทุน ผู้ลงทุนควรศึกษาข้อมูลเพิ่มเติมก่อนตัดสินใจ
