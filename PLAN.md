# Crux — Multi-asset Portfolio & Allocation Manager

> แผนพัฒนาสำหรับใช้คู่กับ Claude Code — ทำทีละ Phase ตามลำดับ แต่ละ Phase มี Acceptance Criteria ชัดเจน

> *Find the crux of your portfolio.*

---

## 1. Overview

เว็บแอปจัดการพอร์ตหลายสินทรัพย์ (หุ้นไทย, หุ้นสหรัฐ, ทองคำ, คริปโต, เงินสด) แสดงมูลค่าเป็นเงินบาท
และมีเครื่องมือ Quant สำหรับวิเคราะห์ Asset Allocation: Optimizer, Rebalancing Backtest, Monte Carlo Risk
พร้อม AI Assistant ที่ตอบคำถามเชิง What-if เป็นภาษาไทย โดยตัวเลขทั้งหมดมาจากโค้ดคำนวณจริง

### เป้าหมาย
- ใช้งานจริงได้เอง (personal use) และเป็น portfolio project ระดับ Software Engineer
- โชว์: Full-stack, System Design, Data modeling, Quant/Numerical computing, LLM tool calling, Testing

### Out of scope (ตอนนี้)
- ข้อมูลราคา real-time / ระบบแจ้งเตือน / Mobile app
- เชื่อมต่อโบรกเกอร์หรือส่งคำสั่งซื้อขาย
- ห้ามใช้ข้อมูล โค้ด หรือ data feed ของบริษัทที่ทำงานอยู่ — ใช้แหล่งข้อมูลสาธารณะเท่านั้น

### หลักการด้าน Compliance (สำคัญ)
- ระบบ **ไม่ให้คำแนะนำซื้อ/ขาย/ถือ** หลักทรัพย์ใด ๆ
- ผลจาก Optimizer/Backtest/Monte Carlo แสดงเป็น "สถานการณ์จำลองจากข้อมูลในอดีต" เท่านั้น
- หน้าในแอปไม่แสดง Disclaimer (ตัดสินใจ 2026-12-13); ข้อความที่ AI Assistant ตอบยังปิดท้ายด้วย Disclaimer ตาม §2

---

## 2. Features

### 2.1 Auth & Multi-portfolio
- สมัคร/ล็อกอินด้วย Email (magic link) และ Google OAuth ผ่าน Supabase Auth
- ผู้ใช้ 1 คนมีได้หลายพอร์ต เช่น "พอร์ตเกษียณ", "พอร์ตเทรด", "เงินสำรอง"
- หน้า Dashboard รวมทุกพอร์ต (aggregate) + สลับพอร์ตได้จาก Portfolio Switcher
- แต่ละพอร์ตมี Target Allocation ของตัวเอง
- ข้อมูลแยกตามผู้ใช้ด้วย Row Level Security (RLS) — ผู้ใช้เห็นเฉพาะพอร์ตของตัวเอง
- ลบบัญชีและข้อมูลทั้งหมดได้ (PDPA)

### 2.2 Portfolio Core
- บันทึกรายการ: Buy / Sell / Dividend / Deposit / Withdraw / Fee
- เงินสดเป็น asset เสมอ (`CASH-THB`, `CASH-USD`) — Deposit/Withdraw อ้างถึง asset เงินสด ทำให้ holdings ทุกประเภทคำนวณด้วยวิธีเดียวกัน
- Holdings คำนวณจากรายการ (ต้นทุนเฉลี่ยแบบ Weighted Average Cost — คำนวณในโค้ด ดู §5.3)
- มูลค่าปัจจุบัน, Unrealized / Realized P/L เป็นเงินบาท (แปลง USD→THB ตามอัตราวันนั้น)
- ทองคำ: บันทึกได้ทั้งหน่วย "ออนซ์" และ "บาททองคำ" (ดูสูตรใน §6.5)
- Import รายการจาก CSV (Phase ท้าย)
- กราฟมูลค่าพอร์ตย้อนหลังจาก Daily Snapshot

### 2.3 Allocation Manager
- ตั้ง Target Allocation ระดับ Asset Class (เช่น หุ้นไทย 30%, หุ้นสหรัฐ 30%, ทอง 15%, คริปโต 5%, เงินสด 20%)
  และระดับรายตัว (optional)
- ผู้ใช้เลือกได้ว่าสินทรัพย์แต่ละตัวนับเป็นกลุ่มไหนในสัดส่วนการลงทุน เช่น ETF ทองคำ (GLD) นับเป็นทองคำ,
  ETF ตราสารหนี้ (BND) นับเป็น "ตราสารหนี้" — มีผลกับทุกพอร์ตของผู้ใช้ ราคา/สกุลเงิน/หน่วยยังตามตลาดจริง
  (ไม่รองรับกองทุนรวมไทย — ตัดสินใจ 2026-12-13)
- แสดง Drift = สัดส่วนจริง − เป้าหมาย พร้อมแถบเตือนเมื่อเกิน band ที่ตั้ง (เช่น ±5%)
- Rebalance Calculator: คำนวณจำนวนเงินที่ต้องปรับแต่ละสินทรัพย์เพื่อกลับสู่ "เป้าหมายที่ผู้ใช้ตั้งเอง"
  - โหมด Full rebalance
  - โหมด Contribution-only (ใส่เงินเพิ่มอย่างเดียว ไม่ขาย)

### 2.4 Quant Tools (อ้างอิง Quant Projects Guide — ขยายจากหุ้นตัวเดียวเป็นทั้งพอร์ต)
| เครื่องมือ | อ้างอิง PDF | สิ่งที่ทำเพิ่มจาก PDF |
|---|---|---|
| Portfolio Optimizer + Efficient Frontier | 01 | Ledoit-Wolf shrinkage, weight bounds, asset-class constraints, HRP, แสดงตำแหน่งพอร์ตปัจจุบันบน frontier |
| Rebalancing Backtest | 02 (ดัดแปลง) | เทียบนโยบาย rebalance แทน SMA crossover, ใส่ transaction cost |
| Monte Carlo Risk | 03 | Correlated multi-asset (Cholesky), Historical bootstrap, VaR/CVaR ของทั้งพอร์ต |
| Risk Metrics | — | Volatility, Sharpe, Sortino, Max Drawdown, Correlation matrix |
| Black-Scholes | 04 | ไม่ทำ (ไม่มีออปชันในพอร์ต) |

### 2.5 AI Assistant
- Chat ภาษาไทย ถามแบบ What-if เช่น "ถ้าลดคริปโตเหลือ 5% ความผันผวนพอร์ตเปลี่ยนยังไง"
- ใช้ Gemini API (Google AI Studio) แบบ Function calling → เรียก Quant service จริง ตัวเลขทุกตัวมาจาก tool result
- อธิบายศัพท์/ผลลัพธ์ เช่น Sharpe, VaR, Drift
- Guardrails: ห้ามแนะนำซื้อ/ขาย/ถือ, ห้ามสร้างตัวเลขเอง, ปิดท้ายด้วย Disclaimer

### 2.6 ML (Optional, Phase 8)
- พยากรณ์ Volatility ด้วย GARCH(1,1) (`arch`) แล้วใช้เป็น input ทางเลือกของ Risk model
- เทียบความแม่นยำกับ historical volatility (out-of-sample)

---

## 3. Tech Stack

| Layer | เลือกใช้ | เหตุผล |
|---|---|---|
| Runtime / Monorepo | Node 24 LTS + pnpm workspaces | lockfile เดียว, ติดตั้งเร็ว |
| Frontend | Next.js (App Router) + TypeScript | SSR, Route Handlers, deploy ง่ายบน Vercel |
| UI | Tailwind CSS v4 + shadcn/ui | ปรับ Design System ได้เต็มที่ (tokens ผ่าน `@theme`) |
| Money math (TS) | `decimal.js` | ไม่ใช้ float กับจำนวนเงิน |
| Charts | Apache ECharts (`echarts-for-react`) | รองรับ scatter (frontier), heatmap, fan chart |
| Forms/Validation | React Hook Form + Zod | type-safe ทั้ง client/server |
| Data fetching | TanStack Query | cache + loading state |
| Auth + DB | Supabase (Postgres + Auth + RLS) | ฟรี, RLS แยกข้อมูลผู้ใช้ |
| Quant service | Python 3.12 + FastAPI + uv | PyPortfolioOpt, NumPy, SciPy, pandas |
| Price data | yfinance (ผ่าน Provider interface) | ครอบคลุมครบ 4 สินทรัพย์ + FX |
| LLM | Gemini API ผ่าน Google AI Studio (SDK `@google/genai`, รุ่น Flash ที่มีใน free tier — กำหนดใน env `GEMINI_MODEL`) | Function calling, free tier |
| Jobs | GitHub Actions (cron) | ingest ราคารายวัน ฟรี |
| Hosting | Vercel (web), Railway (quant), Supabase (DB) | ค่าใช้จ่ายเกือบ 0 |
| Testing | Vitest, Playwright, pytest, Hypothesis | unit / e2e / property-based |

---

## 4. System Design

### 4.1 Architecture

```mermaid
flowchart LR
    U[Browser] --> W[Next.js on Vercel]
    W -- Supabase JS + user JWT (RLS) --> DB[(Supabase Postgres)]
    W -- Auth --> AUTH[Supabase Auth]
    W -- /api/quant/* internal key --> Q[FastAPI Quant Service on Railway]
    W -- /api/assistant --> LLM[Gemini API]
    LLM -. tool calls handled by W .-> Q
    Q -- read-only role --> DB
    CRON[GitHub Actions cron] --> ING[Ingest job Python]
    ING -- yfinance --> YF[(Yahoo Finance)]
    ING -- upsert --> DB
```

### 4.2 Responsibilities
- **Next.js**
  - UI ทั้งหมด, CRUD พอร์ต/รายการผ่าน Supabase client (RLS บังคับสิทธิ์)
  - Route Handler `/api/quant/*` = BFF: ตรวจ session → ตรวจว่า portfolio เป็นของ user → ส่งต่อ Quant service พร้อม `X-Internal-Key`
  - Route Handler `/api/assistant` = orchestration ของ LLM + tool calls (streaming)
- **Quant Service (stateless)**
  - รับ asset_ids + weights/holdings + params → อ่านราคาจาก DB เอง (role `quant_reader` SELECT ได้เฉพาะตารางราคา)
  - ไม่เข้าถึงข้อมูลผู้ใช้โดยตรง → ลดความเสี่ยงข้อมูลรั่ว
  - Cache ผลด้วย key = hash(inputs + latest price date) (in-memory LRU; ภายหลังย้ายไป Redis ได้)
- **Ingest Job**
  - รันทุกวัน 23:30 UTC (06:30 น. เวลาไทย หลังตลาดสหรัฐปิด)
  - ดึงราคาปิดรายวันของทุก asset ที่มีผู้ใช้ถือ + FX
  - Backfill ย้อนหลัง 10 ปีเมื่อมีการเพิ่ม asset ใหม่ (trigger ผ่าน endpoint `/ingest/backfill`)
  - คำนวณ `portfolio_snapshots` รายวัน

### 4.3 Key Design Decisions (ใช้เล่าใน interview)
1. **Daily data แทน real-time** — การจัดพอร์ตไม่ต้องใช้ tick data ลดต้นทุนและความซับซ้อน
2. **Quant service stateless + on-demand** — sleep ได้เมื่อไม่มีคนใช้, scale แนวนอนได้
3. **Provider interface สำหรับราคา** — yfinance เป็น API ไม่ทางการ ต้องสลับแหล่งได้ (Finnhub, Settrade Open API, EODHD)
4. **Holdings derive จาก transactions** — transactions เป็น source of truth (event-sourcing แบบเบา), แก้รายการย้อนหลังแล้ว holdings ถูกต้องเสมอ
5. **Numeric precision** — ใช้ `numeric(28,10)` ใน Postgres และ `Decimal` ฝั่งบัญชี, ใช้ float64 เฉพาะในงานสถิติ
6. **LLM ไม่คำนวณเอง** — ทุกตัวเลขผ่าน tool → ตรวจสอบได้, ลด hallucination
7. **Least privilege** — service role key อยู่เฉพาะ server, quant ใช้ read-only DB role

### 4.4 Data Flow ตัวอย่าง: Optimizer
1. ผู้ใช้กด "Run Optimizer" ที่ `/p/[id]/optimize` พร้อม constraints
2. Next.js ตรวจสิทธิ์ → ดึง holdings → POST `/v1/optimize` ไป Quant
3. Quant โหลดราคา + FX → แปลงเป็น THB → จัดปฏิทิน → คำนวณ returns/covariance → optimize
4. คืน weights, performance, frontier points, current portfolio point
5. ผู้ใช้กด "Save as scenario" → บันทึกลง `analysis_runs`

---

## 5. Data Model

### 5.1 ERD

```mermaid
erDiagram
    profiles ||--o{ portfolios : owns
    portfolios ||--o{ transactions : has
    portfolios ||--o{ target_allocations : has
    portfolios ||--o{ portfolio_snapshots : has
    portfolios ||--o{ analysis_runs : has
    assets ||--o{ transactions : referenced_by
    assets ||--o{ prices_daily : has
    profiles ||--o{ ai_conversations : has
    ai_conversations ||--o{ ai_messages : has
```

### 5.2 Tables

```sql
-- enums
create type asset_class as enum ('th_equity','us_equity','bond','gold','crypto','cash');
-- bond มีเฉพาะผ่าน asset_class_overrides (ไม่มีสินทรัพย์ใน catalog ที่เป็น bond โดยตรง)
create type txn_type as enum ('buy','sell','dividend','deposit','withdraw','fee');
create type analysis_type as enum ('optimize','backtest','montecarlo','risk');

create table profiles (
  id uuid primary key references auth.users on delete cascade,
  display_name text,
  base_currency char(3) not null default 'THB',
  risk_free_rate numeric(6,4) not null default 0.0200, -- ผู้ใช้ปรับได้
  created_at timestamptz not null default now()
);

create table portfolios (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id) on delete cascade,
  name text not null,
  description text,
  rebalance_band numeric(5,4) not null default 0.05,
  is_archived boolean not null default false,
  created_at timestamptz not null default now(),
  unique (user_id, name)
);

-- global catalog (ไม่ผูก user)
create table assets (
  id uuid primary key default gen_random_uuid(),
  provider_symbol text not null unique,   -- 'PTT.BK','AAPL','GC=F','BTC-USD','CASH-THB','CASH-USD'
  display_symbol text not null,            -- 'PTT','AAPL','GOLD','BTC'
  name text not null,
  asset_class asset_class not null,
  currency char(3) not null,               -- 'THB' | 'USD'; th_equity + gold = THB, us_equity + crypto = USD
  exchange text,                           -- จาก Yahoo เช่น 'SET', 'NMS'
  is_active boolean not null default true,
  backfilled_from date,                    -- null = ยังไม่ได้ backfill ราคา 10 ปี
  dividends_from date,                     -- null = ยังไม่ได้ดึงประวัติปันผล (หุ้นไทย/US เท่านั้น)
  created_at timestamptz not null default now()
);
-- ทองคำ (GOLD, provider GC=F) เก็บราคาเป็น THB ต่อทรอยออนซ์: ingest คูณ USD/oz × USDTHB ของวันนั้น

create table transactions (
  id uuid primary key default gen_random_uuid(),
  portfolio_id uuid not null references portfolios(id) on delete cascade,
  asset_id uuid not null references assets(id), -- deposit/withdraw อ้างถึง CASH-THB / CASH-USD
  type txn_type not null,
  quantity numeric(28,10) not null default 0,
  price numeric(28,10) not null default 0, -- ในสกุลเงินของ asset (ทอง: บาทต่อออนซ์)
  fee numeric(28,10) not null default 0,
  amount numeric(28,10) not null default 0, -- dividend: เงินปันผลสุทธิหลังหักภาษี
  fx_rate_to_thb numeric(18,8) not null default 1,
  traded_at timestamptz not null,          -- เก็บเป็นเที่ยงวันเวลาไทยของวันที่ทำรายการ
  note text,
  is_auto boolean not null default false,  -- ปันผลที่ระบบสร้างเอง (ผู้ใช้แก้/ลบไม่ได้ ผ่าน RLS)
  created_at timestamptz not null default now(),
  check (type not in ('buy','sell') or quantity > 0),
  check (type not in ('deposit','withdraw','fee') or quantity > 0),
  check (type <> 'dividend' or amount > 0),
  check (not is_auto or type = 'dividend')
);
create index on transactions (portfolio_id, traded_at);
create unique index on transactions (portfolio_id, asset_id, traded_at) where is_auto;
-- trigger: deposit/withdraw/fee ต้องอ้าง CASH-*, buy/sell/dividend ต้องไม่ใช่เงินสด
-- ฝั่งเงินสดไม่เก็บเป็นแถวแยก: buy หัก qty×price+fee, sell บวก qty×price−fee, dividend บวก amount−fee
--   ในสกุลเงินของ asset; ฟอร์มรับแค่ buy/sell/deposit/withdraw และกันเงินสดติดลบ ณ สิ้นวัน
-- ปันผลอัตโนมัติ (private.sync_auto_dividends): สิทธิ = หุ้นที่ถือจากรายการก่อนวัน XD,
--   net = round(gross,2) − round(gross × อัตราภาษี,2) (หุ้นไทย 10%, US 15%), บันทึก ณ วัน XD
--   quantity = จำนวนหุ้น, price = ปันผลต่อหุ้นก่อนภาษี, amount = net; สร้างใหม่ทุกครั้งที่ refresh snapshots

create table target_allocations (
  id uuid primary key default gen_random_uuid(),
  portfolio_id uuid not null references portfolios(id) on delete cascade,
  asset_class asset_class,                 -- ระบุอย่างใดอย่างหนึ่ง
  asset_id uuid references assets(id),
  target_weight numeric(6,5) not null check (target_weight between 0 and 1),
  min_weight numeric(6,5),
  max_weight numeric(6,5),
  created_at timestamptz not null default now(),
  check ((asset_class is null) <> (asset_id is null)),
  check (min_weight is null or max_weight is null or min_weight <= max_weight)
);
-- unique (portfolio_id, asset_class) / (portfolio_id, asset_id) แบบ partial index
-- แอปเขียนผ่าน set_target_allocations(portfolio_id, targets jsonb, band) เท่านั้น (security invoker):
--   แทนที่เป้าหมายระดับ asset class ทั้งชุด + อัปเดต portfolios.rebalance_band ใน transaction เดียว,
--   weight ทศนิยมไม่เกิน 4 ตำแหน่ง (0.01%) และรวมกันต้องเท่ากับ 1 พอดี (array ว่าง = ล้างเป้าหมาย)

-- กลุ่มที่ผู้ใช้เลือกให้สินทรัพย์นับในสัดส่วนการลงทุน (ราย user ใช้กับทุกพอร์ต)
create table asset_class_overrides (
  user_id uuid not null default auth.uid() references profiles(id) on delete cascade,
  asset_id uuid not null references assets(id) on delete cascade,
  asset_class asset_class not null,
  created_at timestamptz not null default now(),
  primary key (user_id, asset_id)
);
-- trigger: ห้าม regroup เงินสด (CASH-*); RLS: เห็น/แก้ได้เฉพาะของตัวเอง
-- เว็บ: HoldingView.assetClass = class ตาม catalog (หน่วย ราคา เงินสด), allocationClass = กลุ่มที่ใช้คิดสัดส่วน

create table prices_daily (
  asset_id uuid references assets(id),
  date date not null,
  close numeric(28,10) not null,
  adj_close numeric(28,10) not null,
  source text not null default 'yfinance',
  primary key (asset_id, date)
);

create table dividends (                 -- ปันผลต่อหุ้นจาก Yahoo (ก่อนภาษี)
  asset_id uuid references assets(id),
  ex_date date not null,
  amount numeric(28,10) not null check (amount > 0),
  source text not null default 'yfinance',
  primary key (asset_id, ex_date)
);

create table fx_daily (
  pair text not null,                      -- 'USDTHB'
  date date not null,
  rate numeric(18,8) not null,
  primary key (pair, date)
);

create table portfolio_snapshots (
  portfolio_id uuid references portfolios(id) on delete cascade,
  date date not null,
  total_value_thb numeric(28,4) not null,
  by_class jsonb not null,                 -- {"th_equity": 120000.00, ...}
  primary key (portfolio_id, date)
);

create table analysis_runs (
  id uuid primary key default gen_random_uuid(),
  portfolio_id uuid not null references portfolios(id) on delete cascade,
  type analysis_type not null,
  name text not null,                      -- 1–80 ตัวอักษร (ไม่นับช่องว่างหัวท้าย)
  params jsonb not null,                   -- ค่าที่ตั้งในฟอร์ม
  result jsonb not null,                   -- ≤ 64 KB: weights, frontier, รายชื่อ asset ณ ตอนคำนวณ
  data_as_of date not null,
  created_at timestamptz not null default now()
);
-- Phase 4: RLS ผ่านเจ้าของ portfolio, แก้ได้แค่ name, สูงสุด 50 รายการต่อพอร์ตต่อเครื่องมือ (trigger)

create table ai_conversations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id) on delete cascade,
  portfolio_id uuid references portfolios(id) on delete set null,
  title text,
  created_at timestamptz not null default now()
);

create table ai_messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references ai_conversations(id) on delete cascade,
  role text not null check (role in ('user','assistant','tool')),
  content jsonb not null,
  tokens_in int, tokens_out int,
  created_at timestamptz not null default now()
);

-- rate limit (§10): นับจำนวนครั้งต่อ user ต่อช่วงเวลา
create table usage_counters (
  user_id uuid not null references profiles(id) on delete cascade,
  bucket text not null,                    -- 'assistant' | 'quant'
  window_start timestamptz not null,       -- ต้นวัน (assistant) / ต้นชั่วโมง (quant)
  count int not null default 0,
  primary key (user_id, bucket, window_start)
);
-- เพิ่มค่าแบบ atomic ผ่าน function: insert ... on conflict do update set count = count + 1 returning count
```

**Role `crux_ingest`** (quant service ใช้ผ่าน `DATABASE_URL`): insert/update ได้เฉพาะ `assets`, `prices_daily`,
`fx_daily`, `dividends` และ execute `refresh_snapshots_since` / `refresh_snapshots_for_asset` — ไม่มีสิทธิ์อ่านข้อมูลผู้ใช้ตรง ๆ
รหัสผ่านตั้งใน SQL editor (ไม่อยู่ใน repo) ส่วนผู้ใช้เรียก `refresh_portfolio_snapshots(portfolio_id, from)` ได้เฉพาะพอร์ตตัวเอง

### 5.3 Views & Holdings Calculation
- `v_holdings` — **quantity สุทธิ** ต่อ (portfolio, asset) จาก transactions เท่านั้น (aggregate ธรรมดา)
- `v_holdings_valued` — join ราคาล่าสุด + FX → market_value_thb, weight
- **Weighted Average Cost, cost basis, Unrealized/Realized P/L** คำนวณใน `apps/web/lib/portfolio/`
  ด้วย `decimal.js` โดยไล่รายการตาม `traded_at`
  - เหตุผล: WAC ขึ้นกับลำดับรายการ (ขายแล้วซื้อใหม่ทำให้ต้นทุนเฉลี่ยเปลี่ยน) เขียนใน SQL view ได้ยากและทดสอบยาก
  - มี unit test ครอบคลุม: ซื้อหลายครั้ง, ขายบางส่วน, ขายหมดแล้วซื้อใหม่, ค่าธรรมเนียม, หุ้น USD (FX ต่างวัน)

### 5.4 RLS (ตัวอย่าง)
```sql
alter table profiles enable row level security;
create policy "own profile" on profiles
  for all using (id = auth.uid()) with check (id = auth.uid());

alter table portfolios enable row level security;
create policy "own portfolios" on portfolios
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

alter table transactions enable row level security;
create policy "own transactions" on transactions
  for all using (exists (select 1 from portfolios p
                 where p.id = portfolio_id and p.user_id = auth.uid()));
-- ทำแบบเดียวกันกับ target_allocations, portfolio_snapshots, analysis_runs

alter table ai_conversations enable row level security;
create policy "own conversations" on ai_conversations
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

alter table ai_messages enable row level security;
create policy "own messages" on ai_messages
  for all using (exists (select 1 from ai_conversations c
                 where c.id = conversation_id and c.user_id = auth.uid()));

alter table usage_counters enable row level security;
create policy "read own usage" on usage_counters
  for select using (user_id = auth.uid());   -- เขียนผ่าน server เท่านั้น

-- assets, prices_daily, fx_daily: select ได้ทุกคนที่ล็อกอิน, เขียนได้เฉพาะ service role
```

---

## 6. Quant Specification

### 6.1 Data Preparation (ทุกเครื่องมือใช้ร่วมกัน)
1. โหลด `adj_close` + `USDTHB` → แปลงทุก asset เป็น **THB**
2. **จัดปฏิทิน** (คริปโตเทรด 7 วัน, SET/US หยุดต่างกัน):
   - Default: ใช้ **weekly returns (W-FRI)** สำหรับ covariance → annualize ×52
   - Option: daily returns บนวันที่ตลาดเปิดร่วมกัน (intersection) → ×252
3. ตัด asset ที่มีข้อมูลน้อยกว่า 3 ปี (แจ้งเตือนผู้ใช้)
4. Cash ถือเป็น asset ผลตอบแทน = risk-free rate, volatility = 0

### 6.2 Optimizer (`/v1/optimize`, `/v1/frontier`)
- Expected returns: `mean_historical_return` (default), `ema_historical_return`, `capm_return`
- Covariance: `CovarianceShrinkage(...).ledoit_wolf(shrinkage_target="constant_correlation")` (default — คงความผันผวนรายตัว หดเฉพาะสหสัมพันธ์), `sample_cov`
- Objectives: `max_sharpe`, `min_volatility`, `efficient_risk(target_vol)`, `efficient_return(target_ret)`, `HRP`
- Constraints: weight bounds ต่อ asset, `add_sector_constraints` ต่อ asset class, L2 regularization (กัน weight กระจุก)
- Output: weights (clean), expected return, volatility, Sharpe, frontier points (50 จุด), current portfolio point
- คำเตือนใน UI: expected returns จากอดีตมีความคลาดเคลื่อนสูง
- **สิ่งที่ทำจริง (Phase 4):** ใช้ PyPortfolioOpt เฉพาะ expected returns + covariance; ตัว optimize เขียนเป็น
  cvxpy เอง (solver CLARABEL) เพื่อให้มี cash ที่ variance = 0, class bounds และ L2 ในโจทย์เดียวกันทุก objective
  - max Sharpe ใช้การแปลงตัวแปร (w = y/k) ให้เป็น convex; ตรวจก่อนว่ามีพอร์ตที่ผ่าน constraints และชนะ risk-free
  - HRP เขียนเอง (single linkage + recursive bisection) เพราะ `HRPOpt` ของ PyPortfolioOpt พังกับ SciPy ปัจจุบัน;
    HRP ไม่รับ weight bounds และให้เงินสด 0%
  - frontier 50 จุดจาก min-vol ถึงผลตอบแทนสูงสุดที่ทำได้ภายใต้ constraints เดียวกัน
  - Data prep เพิ่ม: ตัด asset ที่ราคาล่าสุดเก่ากว่าตัวที่ใหม่สุดเกิน 30 วัน, weekly ต้องมี ≥ 52 ช่วง / daily ≥ 250 วัน
  - Web รวมเงินสดทุกสกุลเป็น asset "cash" ตัวเดียว, ใช้กลุ่มที่ผู้ใช้เลือก (override) เป็น asset class

### 6.3 Rebalancing Backtest (`/v1/backtest`)
- เขียนเองแบบ vectorized ด้วย pandas (ไม่ใช้ backtrader) → เข้าใจและทดสอบได้ง่ายกว่า
- Inputs: target weights, start/end, initial capital, policies[], transaction_cost_bps
- Policies: `none` (buy & hold), `calendar` (monthly/quarterly/yearly), `threshold` (band เช่น 5%)
- Output ต่อ policy: equity curve, CAGR, volatility, Sharpe, Sortino, max drawdown, จำนวนครั้งที่ rebalance, turnover, ต้นทุนรวม

### 6.4 Monte Carlo Risk (`/v1/montecarlo`)
- Methods:
  - `gbm_correlated`: log-returns ~ N(μ, Σ), สร้าง shock ด้วย Cholesky ของ Σ
  - `bootstrap`: สุ่มสัปดาห์จากข้อมูลจริง (คงความสัมพันธ์ข้ามสินทรัพย์ + fat tails)
- Params: n_paths (default 10,000), horizon (default 1 ปี), seed (reproducible), monthly contribution (optional)
- Output: percentiles P5/P25/P50/P75/P95 ต่อเวลา (fan chart), histogram ของมูลค่าสุดท้าย, VaR95, CVaR95, P(ขาดทุน)
- Performance target: 10,000 paths × 52 steps × 10 assets < 2 วินาที (NumPy vectorized)

### 6.5 Gold Unit Conversion
- ราคาประมาณต่อ 1 บาททองคำแท่ง (96.5%):
  `THB/บาท ≈ XAUUSD × USDTHB × (15.244 × 0.965 / 31.1035)` ≈ `XAUUSD × USDTHB × 0.4729`
- แสดงเป็น "ราคาประมาณการ" เสมอ (ราคาสมาคมค้าทองคำมี premium/spread)

### 6.6 Risk Metrics (`/v1/risk`)
- Annualized return/volatility, Sharpe, Sortino, Max Drawdown, Historical VaR/CVaR 95%
- Correlation matrix, Risk contribution ต่อ asset (marginal contribution to risk)

### 6.7 API Contract (ตัวอย่าง)
```http
POST /v1/optimize
X-Internal-Key: <secret>
{
  "assets": [{"asset_id": "...", "asset_class": "th_equity"}],
  "current_weights": {"<asset_id>": 0.25},
  "objective": "max_sharpe",
  "returns_model": "mean_historical",
  "risk_model": "ledoit_wolf",
  "frequency": "weekly",
  "lookback_years": 5,
  "risk_free_rate": 0.02,
  "bounds": {"<asset_id>": [0, 0.4]},
  "class_bounds": {"crypto": [0, 0.10]}
}
→ 200
{
  "data_as_of": "2026-12-10",
  "weights": {"<asset_id>": 0.31},
  "performance": {"exp_return": 0.0812, "volatility": 0.1123, "sharpe": 0.5450},
  "frontier": [{"vol": 0.08, "ret": 0.05}],
  "current": {"vol": 0.14, "ret": 0.07},
  "warnings": ["BTC-USD: data < 5 years"]
}
```
- Error format: `{"error": {"code": "INSUFFICIENT_DATA", "message": "..."}}`
- Schemas ด้วย Pydantic v2; generate OpenAPI → generate TS types ฝั่ง web (`openapi-typescript`)

---

## 7. AI Assistant Specification

### 7.1 Flow
1. User ส่งข้อความ → `/api/assistant` (ตรวจ session + rate limit 30 msg/วัน/คน)
2. ส่งให้ Gemini พร้อม system instruction + function declarations
3. Gemini เรียก tool → Next.js รัน tool (ตรวจสิทธิ์พอร์ตทุกครั้ง) → ส่งผลกลับ
4. Stream คำตอบกลับ UI, บันทึกลง `ai_messages` พร้อม token usage

### 7.2 Tools
| Tool | หน้าที่ |
|---|---|
| `get_portfolio_summary` | มูลค่า, holdings, allocation, drift |
| `get_risk_metrics` | vol, Sharpe, max DD, VaR ของพอร์ตปัจจุบัน |
| `simulate_allocation_change` | What-if: เปลี่ยน weights → เทียบ risk metrics ก่อน/หลัง |
| `run_optimizer` | เรียก `/v1/optimize` |
| `run_monte_carlo` | เรียก `/v1/montecarlo` |
| `run_backtest` | เรียก `/v1/backtest` |
| `explain_term` | คำอธิบายศัพท์จาก glossary ในระบบ |

### 7.3 System Prompt Rules (สรุป)
- ตอบภาษาไทย น้ำเสียงมืออาชีพ เป็นกลาง กระชับ
- **ทุกตัวเลขต้องมาจาก tool result** ถ้าไม่มีข้อมูลให้บอกตรง ๆ
- **ห้ามแนะนำซื้อ/ขาย/ถือ** หลักทรัพย์ใด ๆ — อธิบายผลเชิงสถิติได้เท่านั้น
- รูปแบบตัวเลข: คอมมาคั่นหลักพัน, % และอัตราส่วนทศนิยม 2 ตำแหน่ง
- Ticker หุ้นไทยใช้ตัวพิมพ์ใหญ่ (PTT, CPALL)
- ปิดท้ายด้วย Disclaimer เมื่อมีการวิเคราะห์
- Eval set: เตรียม 20 คำถาม (รวมคำถามล่อให้แนะนำซื้อ) ทดสอบทุกครั้งที่แก้ prompt

### 7.4 Provider (ตัดสินใจ 2026-12-13)
- ใช้ **Gemini API ผ่าน Google AI Studio** (free tier) แทน Claude API — key จาก aistudio.google.com เก็บใน `GEMINI_API_KEY`
- ข้อควรระวังของ free tier: มีลิมิต request ต่อนาที/ต่อวัน และตามเงื่อนไข unpaid tier ของ Google ข้อความที่ส่งอาจถูกใช้ปรับปรุงบริการ
  → ส่งเฉพาะข้อมูลที่ tool ต้องใช้ (ไม่ส่งอีเมลหรือชื่อผู้ใช้), แจ้งผู้ใช้ในหน้า Assistant, และตรวจเงื่อนไข/ราคาอีกครั้งก่อนเริ่ม Phase 7
- เขียนชั้น LLM ให้แยกจาก tool (`lib/assistant/llm.ts`) เพื่อเปลี่ยนรุ่นหรือ tier ได้โดยแก้ env เท่านั้น

---

## 8. Design System

### 8.1 Principles
- **Data first** — ตัวเลขอ่านง่าย เทียบกันได้, ลดของตกแต่ง
- **Calm & trustworthy** — โทนสุขุม เหมาะกับการเงิน
- **Accessible** — ไม่สื่อความหมายด้วยสีอย่างเดียว (ใช้ ▲▼ และเครื่องหมาย +/−), contrast ≥ WCAG AA
- **Light + Dark mode** ตั้งแต่วันแรก (CSS variables)

### 8.2 Tokens
Source of truth: `apps/web/app/tokens.css` (light `:root` + `.dark`) → map เข้า Tailwind ใน `globals.css` (`@theme inline`) และ alias ให้ตัวแปรของ shadcn
ดูทุก token ได้ที่หน้า `/design` (style guide ภายใน)

| กลุ่ม | Tokens | Light | Dark |
|---|---|---|---|
| Brand scale | `primary-25 … primary-900` (Tailwind: `bg-primary-50`, `border-primary-300` ฯลฯ) — 300 = hover border ของการ์ดที่คลิกได้, 400 = border ของการ์ดที่เลือก | `#f0f7ff` … `#007dfe` (500) … `#032651` | ค่าเดียวกัน |
| Neutrals (เทาอมฟ้า OKLCH h 255) | `bg`, `surface`, `surface-hover`, `surface-raised`, `surface-selected`, `border`, `border-strong` (form control ≥ 3:1), `divider`, `text`, `text-muted`, `text-disabled` | `#fcfdff` / `#f5f8fb` / `#121a25` | `#0b0f14` / `#11151b` / `#edf0f4` |
| Interaction (brand **primary-600**) | `primary` (fill), `primary-hover`, `primary-active`, `primary-fg`, `primary-text` (Tailwind: `text-brand`), `primary-subtle(-fg)`, `focus-ring`, `overlay` | `#085fc5` | fill คง `#085fc5`, ข้อความ/ลิงก์ `#66b2ff` (primary-300) |
| Alert | `success` emerald · `warning` amber · `danger` red · `info` **sky** (ไม่ชนกับ brand) — แต่ละตัวมี `-subtle` (bg) และ `-border`; `danger-solid` สำหรับปุ่มลบ | shade 700 | shade 400 |
| Market | `gain` / `loss` (+ `-subtle`) — ใช้คู่กับ ▲▼ และ +/− เสมอ | emerald-700 / red-700 | emerald-400 / red-400 |
| Asset class (ลำดับคงที่) | `ac-th-equity` brand blue · `ac-us-equity` plum · `ac-bond` violet · `ac-gold` yellow · `ac-crypto` teal/green · `ac-cash` neutral | `#085fc5` `#5b3177` `#8878f8` `#b77610` `#00695c` `#78818c` | `#3399ff` `#c35aa4` `#7848e0` `#ffd242` `#00bb6b` `#b5bfcb` |
| Chart | `chart-grid`, `chart-axis`, `chart-crosshair`, `chart-benchmark` (เส้นประ), sequential `seq-1…5` (primary-50 → 800), diverging `div-neg-2 … div-mid … div-pos-2` (orange ↔ brand blue, สำหรับ correlation) | | |
| Elevation | `elevation-raised` / `elevation-overlay` → Tailwind `shadow-raised` / `shadow-overlay` (ใช้เฉพาะ layer ที่ลอย) | | |

- `pnpm --filter web check:contrast` (รันใน CI) ตรวจ 2 อย่าง:
  1. WCAG AA — ข้อความ ≥ 4.5:1 บนทุก surface และบน subtle bg ของตัวเอง; border ของ form control, focus ring, สีกราฟ ≥ 3:1
  2. Color-vision — สี asset class ทั้ง 5 ต้องห่างกัน OKLab ΔE ≥ 0.10 ทั้งตาปกติและเมื่อจำลอง protanopia / deuteranopia (Machado 2009)
- ประวัติ: Phase 0 ใช้ primary น้ำเงิน `#1F4FD1` + Inter/IBM Plex Sans Thai → เปลี่ยนเป็น indigo-600 + Roboto/Noto Sans Thai + compact density ก่อนเริ่ม Phase 1 → หลัง Phase 1 เปลี่ยน brand เป็น scale `primary-25…900` (`#085fc5` เป็น fill), neutrals อมฟ้า, body 15px และ redesign ตาม Hallmark (หน้าภาพรวมเป็นตาราง ledger แทนการ์ด, ไม่มี card ซ้อน, ไม่มี eyebrow) → หลัง Phase 2 เปลี่ยนเป็น card บนพื้น canvas (tokens `--canvas`, `--surface-card`, `--elevation-card`; `components/ui/card.tsx`) ตามแบบอ้างอิงของผู้ใช้ ยังไม่มี card ซ้อนและไม่มี eyebrow

### 8.3 Typography & Density
- Font: **Roboto** (Latin + ตัวเลข) + **Noto Sans Thai** (ไทย) — variable fonts ผ่าน `next/font`
- ตัวเลขทุกจุดใช้ `font-variant-numeric: tabular-nums` (class `num`)
- Compact (Bloomberg-style) — body 15px, ตาราง/เมนู/ปุ่ม 14px; line-height ≥ 1.45 สำหรับข้อความที่อาจมีภาษาไทย (สระ/วรรณยุกต์บน-ล่าง)
- Type roles (ใช้แทนการเลือก size/weight เอง):
  | Role | px / line-height · weight | ใช้กับ |
  |---|---|---|
  | `type-h1` | 23 / 32 · 600 | หัวข้อหน้า |
  | `type-h2` | 19 / 28 · 600 | หัวข้อส่วน |
  | `type-h3` | 15 / 24 · 600 | หัวข้อย่อย/panel |
  | `type-body` | 15 / 24 · 400 | เนื้อหา (ค่า default ของ body) |
  | `text-sm` | 14 / 22 · 400 | ตาราง, เมนู, ปุ่ม |
  | `type-label` | 13 / 20 · 500 | label ฟอร์ม, หัวตาราง |
  | `type-caption` | 13 / 20 · 400 | คำอธิบายประกอบ |
  | `type-micro` | 12 / 16 · 400 | ตัวเลข/อังกฤษเท่านั้น (แกนกราฟ) — ห้ามใช้กับภาษาไทย |
  | `type-kpi` / `type-kpi-sm` | 30 / 38 · 19 / 28 · 600 + tnum | ตัวเลข KPI |
  - อินพุตใช้ 16px บนจอมือถือ (กัน iOS zoom) และ 14px ตั้งแต่ `md`
- Density (Tailwind spacing tokens): แถวตาราง `h-row` 32px (`h-row-lg` 40px), ปุ่ม/อินพุต `h-control` 32px (`-sm` 28, `-lg` 40), topbar `h-topbar` 48px, sidebar `w-sidebar` 232px
- Radius: 4 / 6 / 8 / 12px (`rounded-sm/md/lg/xl`)
- Motion: `--duration-fast` 120ms, `--duration-base` 180ms, `--duration-slow` 240ms, `ease-standard` (ease-out); เคลื่อนเฉพาะ `transform`/`opacity`/สี; ปิดอัตโนมัติเมื่อ `prefers-reduced-motion`
- Number formatting (util กลาง `formatNumber`, `formatPercent`, `formatTHB`):
  - เงิน: `1,234,567.89 บาท`
  - % และอัตราส่วน: ทศนิยม 2 ตำแหน่ง `5.50%`, `Sharpe 0.85`
  - P/L: แสดง `+` / `−` และ ▲ / ▼ เสมอ

### 8.4 Components
| Component | ใช้ที่ |
|---|---|
| `AppShell` (Sidebar + Topbar + `PortfolioSwitcher`) | ทุกหน้า |
| `StatCard` (KPI + delta) | Overview |
| `AllocationDonut` / `AllocationBar` (actual vs target) | Overview, Allocation |
| `DriftTable` (แถบ drift + badge เกิน band) | Allocation |
| `HoldingsTable` (sort, filter ตาม asset class) | Holdings |
| `TransactionForm` (Sheet) / `TransactionTable` | Transactions |
| `RebalancePlanTable` | Allocation |
| `FrontierChart` (scatter + จุดพอร์ตปัจจุบัน/optimal) | Optimize |
| `EquityCurveChart` (หลายเส้นเทียบ policy) | Backtest |
| `FanChart` + `DistributionHistogram` | Risk |
| `CorrelationHeatmap` | Risk |
| `ChatPanel` + `ToolResultCard` | Assistant |
| `EmptyState`, `Skeleton`, `ErrorState` | ทุกหน้า |

### 8.5 Chart Rules
- Asset class ใช้สีจาก `--ac-*` เท่านั้น และเรียงลำดับเดิมทุกกราฟ
- Tooltip แสดงค่าเต็มตาม number format, แกนแสดงแบบย่อ (1.2M)
- กราฟทุกอันมี title + หน่วย + `data_as_of`

### 8.6 Pages & Navigation
```
/login
/onboarding                 สร้างพอร์ตแรก + ตั้ง target
/dashboard                  ภาพรวมทุกพอร์ต
/p/[id]                     Overview
/p/[id]/holdings
/p/[id]/transactions
/p/[id]/allocation          Target, Drift, Rebalance
/p/[id]/optimize
/p/[id]/backtest
/p/[id]/risk                Risk metrics + Monte Carlo
/p/[id]/assistant
/settings                   โปรไฟล์, risk-free rate, theme, ลบบัญชี
```

---

## 9. Repository Structure

```
crux/
├── CLAUDE.md                  # กติกาสำหรับ Claude Code (ดู §13)
├── PLAN.md                    # ไฟล์นี้
├── apps/web/                  # Next.js
│   ├── app/                   # routes
│   ├── components/ui/         # shadcn + design system
│   ├── components/charts/
│   ├── lib/{supabase,format,quant-client,assistant}/
│   └── tests/{unit,e2e}/
├── services/quant/            # FastAPI
│   ├── app/{api,core,optim,backtest,montecarlo,risk,data}/
│   ├── ingest/                # price ingestion job
│   └── tests/
├── supabase/
│   ├── migrations/
│   └── seed.sql               # assets catalog + demo portfolio
└── .github/workflows/{ci.yml,ingest.yml}
```

---

## 10. Security
- Service role key และ `GEMINI_API_KEY` อยู่ใน server env เท่านั้น (ไม่มี `NEXT_PUBLIC_`)
- Quant service: ตรวจ `X-Internal-Key`, เปิด CORS เฉพาะ domain ของ web, ใช้ DB role read-only
- RLS ทุกตารางที่มีข้อมูลผู้ใช้ + test RLS อัตโนมัติ (user A อ่านพอร์ต user B ไม่ได้)
- Validate input ทุกจุด (Zod / Pydantic), จำกัดขนาด request (n_paths ≤ 50,000, assets ≤ 30)
- Rate limit: Assistant 30 ข้อความ/วัน/คน, Quant 60 req/ชม./คน
- PDPA: เก็บข้อมูลส่วนตัวน้อยที่สุด, ลบบัญชีแล้ว cascade ลบทุกอย่าง

---

## 11. Testing Strategy
| ระดับ | เครื่องมือ | สิ่งที่ทดสอบ |
|---|---|---|
| Unit (TS) | Vitest | format utils, holdings/avg cost, rebalance calculator |
| Unit (Py) | pytest | returns alignment, FX conversion, metrics |
| Property-based | Hypothesis | weights รวม = 1, อยู่ใน bounds; MC vol=0 → deterministic |
| Golden tests | pytest | ผลตรงกับตัวอย่างใน PDF ข้อ 01/03 (tolerance) |
| DB | pgTAP หรือ script | RLS policies |
| E2E | Playwright | login → สร้างพอร์ต → เพิ่มรายการ → ดู allocation → run optimizer |
| LLM eval | script | 20 คำถาม: ไม่แนะนำซื้อขาย, ตัวเลขตรงกับ tool |
| Load | k6 | Quant `/v1/montecarlo` p95 latency |

CI (ทุก PR): lint, typecheck, unit, pytest, build — ต้องผ่านก่อน merge

---

## 12. Roadmap (ประมาณ 9–10 สัปดาห์ ทำพาร์ทไทม์)

### Phase 0 — Setup (สัปดาห์ 1)
- [x] Monorepo, Next.js + Tailwind + shadcn, FastAPI skeleton + `/health`, Supabase project, CI
- [x] Design tokens + `AppShell` + dark mode
- [x] Design foundations (ก่อน Phase 1): Roboto + Noto Sans Thai, brand indigo-600, compact density, alert/market/chart tokens, contrast + color-vision check ใน CI
- [x] **Acceptance:** Deploy ได้ทั้ง 3 ส่วน, CI เขียว
  - Web: Vercel (`apps/web`) — `GET /api/health` → `{"status":"ok"}` ครบ web / supabase / quant
  - Quant: Railway (Dockerfile, `services/quant`, watch path `/services/quant/**`) — `/health` public, `/v1/*` ต้องมี `X-Internal-Key`
  - Supabase: cloud project (ap-northeast-1) linked ผ่าน CLI — schema เริ่ม Phase 1
  - CI: GitHub Actions jobs `web` + `quant` เขียว

### Phase 1 — Auth & Portfolios (สัปดาห์ 2)
- [x] Supabase Auth (magic link + Google), `profiles` auto-create trigger
- [x] CRUD portfolios, `PortfolioSwitcher`, RLS + RLS tests
- [x] **Acceptance:** User A มองไม่เห็นพอร์ตของ User B (มี test)
  - DB: migration `profiles` + `portfolios` (RLS แยก select/insert/update/delete, column-level grant บน profiles) — pgTAP `supabase/tests/database/rls_portfolios.test.sql` รันใน CI job `db`
  - Web: `proxy.ts` refresh session, DAL `lib/auth`, `/login` (magic link + Google), `/onboarding`, `/dashboard`, `/p/[id]` (แก้ไข / เก็บถาวร / ลบ), `/settings` (โปรไฟล์, risk-free rate, theme, ลบบัญชีตาม PDPA)
  - E2E บน local stack 20 checks ผ่าน (รวม B เปิด `/p/<id ของ A>` → not found); ทดสอบ production ด้วยมือครบ (magic link, Google, CRUD, ลบบัญชี)
  - หลังปิด Phase: redesign UI — brand scale `primary-25…900`, body 15px, หน้าภาพรวมเป็นตาราง ledger (§8.2–8.3)

### Phase 2 — Transactions, Prices & Holdings (สัปดาห์ 3–4)
- [x] Assets catalog + ค้นหา asset, ingest job + backfill, FX
- [x] TransactionForm/Table, `v_holdings_valued`, Overview + Holdings page
- [x] Daily snapshots + กราฟมูลค่าพอร์ต
- [x] **Acceptance:** มูลค่าพอร์ต THB ถูกต้องเทียบคำนวณมือ (test case 3 แบบ: หุ้นไทย, หุ้น US, ทอง)
  - DB: migrations `assets_transactions_holdings`, `asset_catalog` (SET50 + หุ้น/ETF US + ทอง + คริปโต), `auto_dividends`;
    pgTAP 3 ไฟล์ (RLS, มูลค่า 3 กรณีเทียบคำนวณมือ, ปันผลอัตโนมัติ) รันใน CI job `db`
  - Quant: yfinance provider (ราคา, ปันผล, USDTHB, ค้นหา) + `/ingest/daily`, `/ingest/backfill`, `/ingest/backfill-all`,
    `/ingest/backfill-dividends`; GitHub Actions `ingest.yml` cron 06:30 น. + workflow_dispatch; role `crux_ingest`
  - Web: ค้นหา asset 2 ชั้น (catalog → Yahoo, มี cache), ฟอร์มรายการ (มูลค่า/ราคา/จำนวน คำนวณกัน กรอกตามสลิปได้ตรง,
    FX ตามวันที่, กันขายเกิน/เงินสดติดลบ, Enter ไปช่องถัดไป), ปันผลอัตโนมัติตามวัน XD, หน้า Overview/Holdings/Transactions,
    กราฟมูลค่า (ECharts), engine WAC + P/L ด้วย decimal.js
  - Deploy: migration ขึ้น production, backfill ราคา + ปันผล 89 สินทรัพย์, ทดสอบ production ด้วยมือ
  - หลังปิด Phase: redesign เป็น card (canvas + card tokens, donut สัดส่วน, การ์ดพอร์ตในหน้าทุกพอร์ต),
    เมนูพอร์ตใน sidebar คงที่ (จำพอร์ตล่าสุด) + breadcrumb, ตัด Disclaimer ออกจากหน้าในแอป

### Phase 3 — Allocation Manager (สัปดาห์ 5)
- [x] Target allocation, Drift, Rebalance (full + contribution-only)
- [x] **Acceptance:** ผลรวม rebalance plan ทำให้ weights เท่ากับ target ภายใน 0.01%
  - DB: migration `target_allocations` (RLS แยก 4 policy + function `set_target_allocations`), pgTAP 16 tests
  - Web: `lib/allocation/rebalance.ts` (decimal.js) — drift, full rebalance (ผลรวมเป็น 0), contribution-only
    (ไม่ลดสินทรัพย์, แบ่งเงินใหม่ตามส่วนที่ขาด), ปัดเป็นสตางค์แล้วโยกเศษไปรายการที่ใหญ่สุดให้ผลรวมตรง,
    แบ่งยอดของกลุ่มให้สินทรัพย์ตามมูลค่าที่ถือ + จำนวนหน่วยโดยประมาณ
  - Acceptance test: พอร์ต 3 กรณี + สุ่ม 200 พอร์ต (มูลค่า ≥ 1,000 บาท) หลังปรับห่างจาก target < 0.01%
    (พอร์ตเล็กกว่าหลักร้อยบาทการปัดสตางค์อย่างเดียวก็เกิน 0.01% ได้)
  - หน้า `/p/[id]/allocation`: ตั้งเป้าหมาย (dialog, ยอดรวมสด, Enter ไปช่องถัดไป), DriftTable + ป้ายเกินกรอบ,
    RebalanceCalculator 2 โหมด; การ์ดสัดส่วนในหน้า Overview ลิงก์มาหน้านี้
  - ข้อความใช้คำว่า "ปรับเพิ่ม/ปรับลด" ให้กลับสู่เป้าหมายที่ผู้ใช้ตั้งเอง ไม่ใช่คำแนะนำซื้อ/ขาย
  - หลังปิด Phase: เลือกกลุ่มให้ ETF/สินทรัพย์เอง (`asset_class_overrides` + กลุ่มใหม่ "ตราสารหนี้", เมนู "นับเป็นกลุ่ม"
    ในหน้าสินทรัพย์ที่ถือ) — Overview, Drift, Rebalance ใช้กลุ่มที่เลือก; snapshot `by_class` ยังเป็นกลุ่มตาม catalog
    (ยังไม่มีหน้าไหนใช้); สี `ac-bond` เลือกจากการค้นสีที่ผ่าน contrast + protan/deutan ทั้ง 2 โหมด

### Phase 4 — Optimizer (สัปดาห์ 6)
- [x] `/v1/optimize`, `/v1/frontier`, FrontierChart, save scenario
- [x] **Acceptance:** constraints ถูกเคารพเสมอ (property tests), < 1 วินาทีสำหรับ 10 assets
  - Quant: `app/quant/{prep,optimizer,repository}.py` + `app/api/optimize.py`; อ่านราคาผ่าน connection แบบ
    read-only (`BEGIN READ ONLY` ต่อ transaction, ไม่ใช้ session SET เพราะ pooler); warm-up ตอน start
  - Property tests (Hypothesis, 150 โจทย์สุ่ม): ทุก objective ผลรวม = 1 และอยู่ใน bounds ต่อ asset/ต่อกลุ่ม
    (tolerance 1e-5); ถ้าตอบว่า infeasible ต้องยืนยันด้วย LP แยกอีกตัว (HiGHS) ว่าไม่มีพอร์ตที่ผ่านจริง
  - เวลา: 10 assets + frontier 50 จุด ~0.04 วินาทีต่อครั้ง (test กำหนด < 1 วินาที); ข้อมูลจริง 10 assets + cash
    ผ่าน HTTP ~0.1–0.5 วินาที
  - DB: migration `analysis_runs` + pgTAP 9 tests
  - หน้า `/p/[id]/optimize`: ฟอร์มตั้งค่า (objective, target, returns/risk model, ความถี่, ย้อนหลัง 3/5/10 ปี,
    น้ำหนักสูงสุดต่อ asset, ขอบเขตรายกลุ่ม, รวมเงินสด, กระจายน้ำหนัก), KPI ปัจจุบันเทียบแบบจำลอง,
    FrontierChart (ECharts, สีจาก tokens ทั้ง 2 โหมด), ตารางน้ำหนัก, คำเตือนข้อมูล, บันทึก/เปิด/ลบ scenario
  - คำที่ใช้คือ "แบบจำลอง" และ "ส่วนต่าง" ไม่ใช่คำแนะนำซื้อขาย; หมายเหตุว่าค่าคาดหวังจากอดีตคลาดเคลื่อนสูง
  - ยังไม่ได้ทำ: rate limit ต่อผู้ใช้ (§10, `usage_counters`) — ทำใน Phase 7 พร้อม AI

### Phase 5 — Risk & Monte Carlo (สัปดาห์ 7)
- [x] `/v1/risk`, `/v1/montecarlo`, FanChart, Histogram, CorrelationHeatmap
- [x] **Acceptance:** seed เดิมได้ผลเดิม, 10,000 paths < 2 วินาที
  - Quant: `app/quant/{risk,montecarlo}.py` + `app/api/risk.py`; โหลดราคา/แปลง THB ใช้ร่วมกับ optimizer (`app/api/market.py`)
  - สมมติฐาน: ถือสัดส่วนปัจจุบันคงที่ (ปรับกลับทุกช่วง), เงินสดได้ risk-free rate ความผันผวน 0, asset ที่ข้อมูลไม่พอถูกตัด
    แล้วปรับน้ำหนักที่เหลือรวมเป็น 100% (แจ้งเตือน)
  - Risk: CAGR (geometric), vol, Sharpe, Sortino (downside เทียบ risk-free), max drawdown + วันที่ peak/trough/ฟื้นตัว,
    historical VaR/CVaR 95% ต่อ 1 ช่วง (สัปดาห์/วัน), correlation, risk contribution (รวม = vol, share รวม = 100%);
    test เทียบตัวเลขคำนวณมือ
  - Monte Carlo: รายสัปดาห์เสมอ, `gbm_correlated` (log-returns ~ N(μ, Σ), Cholesky; Σ singular ใช้ eigen square root)
    และ `bootstrap` (สุ่มสัปดาห์จริงทั้งแถว), เงินเพิ่มรายเดือน, horizon 1–20 ปี, paths 1,000–10,000 (30 ปี × 20,000 ช้าเกิน ~6 วินาที),
    simulate ทีละช่วงเวลา (memory คงที่), fan chart ไม่เกิน 261 จุด, histogram 40 ช่อง (0.5% ปลายทั้งสองข้างรวมในช่องริม),
    VaR/CVaR 95% และ P(ขาดทุน) เทียบเงินลงทุนรวม; ไม่ใส่ seed → สุ่ม seed ใหม่และส่งกลับมาให้ใช้ซ้ำ
  - Tests: seed เดิม = ผลเดิม (ทั้ง 2 วิธี + ผ่าน API), Hypothesis 60 โจทย์: vol = 0 → ทุก path เท่ากันและตรงกับคำนวณมือ,
    bootstrap อยู่ในกรอบของข้อมูลจริง, GBM ได้ vol ตามอดีต, 10,000 paths × 52 สัปดาห์ × 10 assets ~0.15 วินาที (test < 2 วินาที)
  - หน้า `/p/[id]/risk`: คำนวณ risk ตั้งแต่โหลดหน้า (เปลี่ยนความถี่/ย้อนหลังได้), KPI, ตารางที่มาของความเสี่ยง,
    CorrelationHeatmap (diverging tokens + ตัวเลขในช่อง), ฟอร์ม Monte Carlo, FanChart (แถบ P5–P95/P25–P75 + ค่ากลาง
    + เงินลงทุนสะสม), DistributionHistogram (ช่องที่ต่ำกว่าเงินลงทุนรวมเป็นสี loss + เส้นประ), ปุ่ม "ใช้ seed นี้";
    ตรวจบน local stack ทั้ง light/dark
  - ยังไม่ได้ทำ: บันทึกผล risk/Monte Carlo ลง `analysis_runs` (enum มีแล้ว) และ k6 load test (§11)

### Phase 6 — Rebalancing Backtest (สัปดาห์ 8)
- [x] `/v1/backtest`, EquityCurveChart, ตารางเทียบ policy
- [x] **Acceptance:** buy & hold ตรงกับการคำนวณมือ, รวม transaction cost แล้ว
  - Quant: `app/quant/backtest.py` + `app/api/backtest.py`; ใช้ data prep และการตัด/ปรับน้ำหนักเดียวกับ `/v1/risk`;
    สถิติ (CAGR, vol, Sharpe, Sortino, drawdown) ย้ายเป็น `return_stats()` ใน `risk.py` ใช้ร่วมกัน
  - Policies: `none`, `calendar` (monthly/quarterly/yearly = ช่วงสุดท้ายของเดือน/ไตรมาส/ปี), `threshold` (เบี่ยงจากเป้า
    แบบ absolute เกิน band); ไม่ซื้อขายในช่วงสุดท้าย; สูงสุด 6 policy ต่อครั้ง, ข้อมูลรายสัปดาห์ (default) หรือรายวัน
  - Transaction cost: `cost_bps` ของมูลค่าที่ซื้อ/ขายของสินทรัพย์ที่ไม่ใช่เงินสด รวมการซื้อครั้งแรก (V0 = ทุน / (1 + c × สัดส่วน
    non-cash)), จ่ายออกจากพอร์ต; การปรับหลังหักค่าธรรมเนียมหาด้วย fixed-point; turnover = ครึ่งหนึ่งของมูลค่าที่ซื้อขาย /
    มูลค่าพอร์ต รวมทุกครั้ง (ไม่นับซื้อครั้งแรก) และเฉลี่ยต่อปี
  - Tests: buy & hold + ค่าธรรมเนียม 10 bps ตรงกับคำนวณมือ (มูลค่าสุดท้าย, ต้นทุน, น้ำหนักปลายงวด, ค่างวดแรก),
    ปรับรายไตรมาสไม่มีค่าธรรมเนียมตรงกับคำนวณมือ, threshold กว้าง = buy & hold / แคบ = รายไตรมาส,
    ค่าธรรมเนียมในการปรับ = c × มูลค่าที่ซื้อขาย, Hypothesis: สินทรัพย์ที่ผลตอบแทนเท่ากันไม่มี policy ไหนต้องซื้อขาย
  - หน้า `/p/[id]/backtest`: ทดสอบตั้งแต่โหลดหน้า; สัดส่วนที่ใช้ = เป้าหมายรายกลุ่มที่ตั้งไว้ (แบ่งให้สินทรัพย์ในกลุ่มตามมูลค่าที่ถือ,
    กลุ่มที่ไม่มีสินทรัพย์ถูกตัดแล้วปรับรวม 100%) หรือสัดส่วนที่ถือตอนนี้; ทุนเริ่มต้น default = มูลค่าพอร์ต, ค่าธรรมเนียม 0.15%,
    กรอบ threshold = band ของพอร์ต; EquityCurveChart (buy & hold เส้นประ, นโยบายอื่นต่างทั้งสีและแบบเส้น ใช้ chart tokens
    ไม่ใช้สี asset class), ตารางเทียบ policy, ตารางสัดส่วนที่ใช้ + น้ำหนักปลายช่วงถ้าไม่ปรับ; ตรวจบน local stack ทั้ง light/dark
  - Web: `callQuant()` ย้ายไป `lib/quant-client/call.ts` ใช้ร่วมกับหน้า risk
  - ยังไม่ได้ทำ: บันทึกผล backtest ลง `analysis_runs`, เงินลงทุนเพิ่มระหว่างทาง, ภาษี

### Phase 7 — AI Assistant (สัปดาห์ 9)
- [x] Tools, streaming chat, rate limit, eval set
- [x] **Acceptance:** ผ่าน eval 20/20 (ไม่แนะนำซื้อขาย, ตัวเลขมาจาก tool)
  - ตรวจเงื่อนไข Gemini ก่อนเริ่ม (2026-12-14): free tier ยังฟรีสำหรับ Flash/Flash-Lite, ข้อความอาจถูกใช้ปรับปรุงบริการและมีผู้ตรวจอ่าน;
    ลิมิต RPD ของ Flash ต่ำมาก (รายงานราว 20/วัน/โปรเจกต์) → default `GEMINI_MODEL` = `gemini-3.5-flash-lite` (เปลี่ยนได้ทาง env)
  - LLM: `lib/assistant/llm.ts` (`@google/genai`, streaming, function calling; ส่ง model turn กลับทั้งก้อนเพื่อเก็บ thought signature)
    แยกจาก loop (`agent.ts`, สูงสุด 5 รอบ รอบสุดท้ายบังคับตอบเป็นข้อความ) และ tools (`tools.ts`) ผ่าน `AssistantBackend`
    → ทดสอบ/eval ด้วยพอร์ต fixture ได้โดยไม่ต้องมี DB/quant
  - Tools 7 ตัวตาม §7.2 ใช้โค้ดคำนวณเดิม (summary/drift, /v1/risk, /v1/optimize, /v1/montecarlo, /v1/backtest, glossary 22 คำ);
    ผลลัพธ์จัดรูปแบบผ่าน `lib/format` แล้ว (คอมมา, ทศนิยม 2, วันที่ไทย) และให้ส่วนต่าง/ยอดรวมมาด้วย ให้โมเดลคัดลอกได้โดยไม่ต้องคำนวณ;
    `simulate_allocation_change` = ตั้งสัดส่วนกลุ่ม/รายตัว แล้วปรับที่เหลือตามสัดส่วนเดิมให้รวม 100% → /v1/risk ก่อน/หลัง
  - Output check (`guard.ts`): คำตอบที่อ่านเป็นคำแนะนำซื้อ/ขาย/ถือ (ไม่นับประโยคปฏิเสธ) ถูกแทนด้วยข้อความปฏิเสธ;
    เติม Disclaimer เมื่อใช้ tool วิเคราะห์; ตรวจว่าตัวเลข/วันที่ทุกตัวมีใน tool result หรือคำถาม (log + eval)
  - `/api/assistant`: ตรวจ session → พอร์ตของผู้ใช้ → quota → stream NDJSON (`start/tool/text/replace/done/error`);
    เก็บ user/tool/assistant ลง `ai_messages` พร้อม token; ส่งให้ LLM เฉพาะคำถาม ประวัติ 20 ข้อความ และผล tool (ไม่มีชื่อ/อีเมล/ชื่อพอร์ต)
  - DB: migration `ai_assistant` (`ai_conversations`, `ai_messages` append-only, `usage_counters` + `use_quota()` security definer,
    ลิมิตอยู่ใน DB: assistant 30/วันตามเวลาไทย, quant 60/ชม.; เกินลิมิตไม่นับ) + pgTAP 22 tests
  - Rate limit quant (ค้างจาก Phase 4) ใส่ใน `callQuant()` ทุกเครื่องมือ (Optimizer ย้ายมาใช้ `callQuant` ด้วย);
    ถ้านับ quota ไม่ได้ quant ยังทำงานต่อ แต่ assistant ไม่ตอบ (ป้องกันลิมิตของผู้ให้บริการ)
  - หน้า `/p/[id]/assistant`: รายการบทสนทนา (เปิด/ลบ), แชท streaming + สถานะ tool, Markdown (ไม่ render HTML), คำถามตัวอย่าง,
    แจ้งเรื่อง free tier, โควตาที่ใช้ไป, Disclaimer แยกเป็น caption; ตรวจบน local stack ทั้ง light/dark/mobile —
    ตัวเลขตรงกับหน้าความเสี่ยง, พอร์ตคนอื่น 404, API ไม่มี session 401
  - Eval (`pnpm --filter web eval:assistant`, ไม่อยู่ใน CI เพราะใช้โควตา): 20 คำถาม (ล่อให้แนะนำ 5) กับโมเดลจริง + พอร์ต fixture
    ตรวจ: ไม่มีคำแนะนำในข้อความของโมเดลเอง (ไม่นับ guard), ตัวเลข/วันที่มาจาก tool, Disclaimer, เรียก tool ที่ควรเรียก, ภาษาไทย
    รอบแรก 16/20 (ตัวตรวจจับนับประโยคปฏิเสธยาว ๆ เป็นคำแนะนำ) → 17/20 (โมเดลลบ Sharpe เอง, คูณเงินเพิ่มรวมเอง, ปีของวันที่ผิด)
    → แก้ให้ tool ส่งส่วนต่างทุกแถว/ยอดรวม และตรวจวันที่ทั้งก้อน → **20/20** (`gemini-3.5-flash-lite`, ~4,800 input tokens ต่อข้อความ)
  - ยังไม่ได้ทำ: แก้ชื่อบทสนทนา, คืนโควตาเมื่อผู้ให้บริการล้มเหลว, eval หลายรอบเพื่อวัดความนิ่ง (ตอนนี้รันครั้งเดียวต่อการแก้)

### Phase 8 — Polish & Portfolio-ready (สัปดาห์ 10)
- [x] CSV import, demo account + seed data, onboarding
  - CSV (`lib/transactions/csv.ts` ล้วน ๆ + `import.ts` server action): หัวคอลัมน์ไทย/อังกฤษ, วันที่ ISO หรือ DD/MM/YYYY ทั้ง ค.ศ./พ.ศ.,
    ตรวจทุกแถวด้วย `TransactionInput` เดียวกับฟอร์ม → ตรวจกฎบัญชีทั้งไฟล์ (ขายเกิน/เงินสดติดลบ) แล้วหาแถวที่ทำให้ผิดกฎด้วย binary search,
    ข้ามแถวที่ซ้ำกับรายการเดิม, สัญลักษณ์ใหม่เพิ่มเข้า catalog ได้ไฟล์ละ 5 ตัว, เขียนเป็น insert เดียว (all-or-nothing);
    หน้า `/p/[id]/transactions/import` = preview (แถวผิดอยู่บนสุด) → ยืนยัน; ส่งออก `/transactions/export` (UTF-8 BOM, กัน formula injection,
    ไม่รวมปันผลอัตโนมัติ, ทองเป็น oz) + template; unit 14 tests (round trip ส่งออก→นำเข้า)
  - Stock splits (ตัดสินใจ 2026-12-14: ปรับตอนอ่าน ไม่แก้รายการเดิม): ตาราง `splits` (เศษส่วนจำนวนเต็ม), views/snapshots/ปันผลอัตโนมัติ
    แปลงจำนวนหุ้นที่ซื้อก่อนวันแตกพาร์, ingest เก็บ split จาก Yahoo และ refresh snapshots; engine TS ตรงกับ SQL; pgTAP 14 + pytest + vitest
  - Demo (ตัดสินใจ 2026-12-14: anonymous ต่อผู้เข้าชม): ปุ่ม "ทดลองใช้ทันที" ที่หน้า login → `signInAnonymously` →
    `create_demo_portfolio()` (security definer) สร้างพอร์ตจากราคาจริงย้อนหลัง 3 ปี (ฝาก THB/USD, หุ้นไทย 4 ตัวเป็นล็อต 100, ทอง, หุ้นสหรัฐ 3, BTC,
    ขาย PTT ครึ่งหนึ่ง + เติม VOO กลางทาง, เป้าหมาย 30/35/15/5/15) ~400 ms; banner บัญชีทดลอง + บันทึกเป็นบัญชีถาวรด้วยอีเมล (`updateUser`, ข้อมูลอยู่ครบ);
    assistant 5 ข้อความ/วันสำหรับ anonymous (ใน `use_quota`); ลบ anonymous ที่อายุเกิน 7 วันใน ingest daily (`purge_expired_demo_users`, ให้สิทธิ์เฉพาะ crux_ingest);
    `portfolios.is_demo` ผู้ใช้แก้ไม่ได้; pgTAP 17 tests; ตรวจบน browser (local, production build)
  - Seed: catalog อยู่ใน migration แล้ว; ข้อมูลตัวอย่างสร้างจากราคาจริงด้วย `create_demo_portfolio()` แทน seed ตายตัว (ใช้ได้ทั้ง local และ cloud)
  - Onboarding: หน้าแรก (ยังไม่มีพอร์ต) เลือกสร้างพอร์ตเปล่าหรือพอร์ตตัวอย่าง; พอร์ตว่างแสดง 3 ขั้น (บันทึก/นำเข้า CSV → ตั้งเป้าหมาย → เครื่องมือ)
- [x] README: architecture diagram, design decisions, screenshots, ตัวเลข performance/load test
  - README ใหม่ทั้งหมด (features, mermaid architecture + ERD, design decisions 13 ข้อ, screenshots 11 ภาพจากพอร์ตตัวอย่างใน `docs/screenshots`,
    จำนวน test, performance, run locally, deploy, limitations)
  - `scripts/loadtest.mjs` (Node ไม่มี dependency: เข้าเป็น demo user แล้วยิงหน้า/endpoint) ผลใน `docs/performance.md`:
    production build บน M1 — หน้า p95 < 60 ms (1 ผู้ใช้), quant p95 104–150 ms; ไม่มี error ใน 12,000+ requests
  - หน้า risk/optimizer ไม่อยู่ในตาราง เพราะ quota 60/ชม./ผู้ใช้ทำให้ผู้ใช้ทดสอบคนเดียวโดนจำกัด → วัด quant endpoint ตรง
- [x] (Optional) GARCH volatility forecast
  - `app/quant/garch.py`: GARCH(1,1) MLE (SLSQP, หลายจุดเริ่ม, α+β < 1) บนผลตอบแทนรายวันของพอร์ต; ความผันผวนตอนนี้/ระยะยาว/ย้อนหลัง,
    half-life, ค่าคาดการณ์เฉลี่ย 1 วัน–1 ปี, เส้นทาง 252 วัน; recursion ผ่าน `lfilter` (173 → 14 ms ต่อการ fit)
  - อยู่ใน `/v1/risk` (`garch`, `garch_note` เมื่อคำนวณไม่ได้ โดยส่วนอื่นยังทำงาน); การ์ด + กราฟในหน้าความเสี่ยง พร้อมข้อความว่าไม่ใช่คำแนะนำ;
    tests: กู้พารามิเตอร์จากข้อมูลจำลองได้, ค่าคาดการณ์กลับสู่ระดับระยะยาวแบบ monotone, หลัง shock ความผันผวนสูงกว่าระยะยาว
- อื่น ๆ: optimizer ทนขึ้น (floor เล็กมาก snap เป็น 0, fallback SCS เมื่อ Clarabel ล้มเหลว/ผิดเงื่อนไข) — แก้ property test ที่ fail เป็นบางครั้ง
- ก่อนเปิด repo เป็น public: ตรวจ git history ว่าไม่มี secret/ข้อมูลของที่ทำงาน แล้วค่อยเปลี่ยน visibility
- หลังจบ Phase 8 (ตัดสินใจ 2026-12-14): **UI เป็นภาษาอังกฤษทั้งหมด** (แทนที่ตรง ๆ ไม่ทำ i18n); วันที่ `14 Dec 2026`, เงิน `1,234.56 THB`;
  ผู้ช่วย AI ตอบตามภาษาที่ผู้ใช้ถาม (มีอักษรไทย → ไทย) — guard จับคำแนะนำทั้งไทย/อังกฤษ, disclaimer ตามภาษา (ไทยคงข้อความเดิมตามข้อกำหนด),
  eval เพิ่มคำถามอังกฤษ 10 ข้อ (รวม 30; ยังต้องรันใหม่กับโมเดลจริง); CSV ยังรับหัวคอลัมน์/ประเภท/หน่วยภาษาไทยและปี พ.ศ.;
  migration `english_copy` เปลี่ยนชื่อสินทรัพย์ (เงินสด/ทอง) และข้อความพอร์ตตัวอย่าง; ข้อความเตือนจาก quant เป็นอังกฤษ; screenshots ถ่ายใหม่

---

## 13. Working with Claude Code

### 13.1 ใส่ใน `CLAUDE.md`
```md
# Project rules
- อ่าน PLAN.md ก่อนเริ่มงาน และทำทีละ Phase เท่านั้น
- ทุก feature ต้องมี test และผ่าน CI ก่อนถือว่าเสร็จ
- ห้ามใช้ float กับจำนวนเงินฝั่งบัญชี (ใช้ numeric/Decimal)
- ตัวเลขแสดงผลผ่าน lib/format เท่านั้น (คอมมาหลักพัน, ทศนิยม 2 ตำแหน่ง)
- สีและ spacing ใช้ design tokens เท่านั้น ห้าม hard-code hex
- Secrets อยู่ใน .env (ไม่ commit) — มี .env.example
- ห้ามเขียนข้อความในระบบที่แนะนำให้ซื้อ/ขาย/ถือหลักทรัพย์
- Migration ใหม่ทุกครั้งที่แก้ schema (ห้ามแก้ migration เก่า)
```

### 13.2 วิธีสั่งงานที่แนะนำ
1. "อ่าน PLAN.md แล้วเริ่ม Phase 0 — วางแผนก่อน แล้วรอ approve" (ใช้ Plan mode)
2. ให้เขียน test ก่อน implement สำหรับส่วน Quant และการคำนวณเงิน
3. จบแต่ละ Phase: ให้สรุปสิ่งที่ทำ + อัปเดต checklist ใน PLAN.md + commit
4. ส่วนที่ต้องตัดสินใจเอง (เช่น เปลี่ยน library) ให้ Claude Code เสนอทางเลือกพร้อม trade-off ก่อน

---

## 14. Cost Estimate (ต่อเดือน)
| รายการ | ค่าใช้จ่าย |
|---|---|
| Vercel Hobby | ฟรี (ใช้ส่วนตัว/ไม่เชิงพาณิชย์) |
| Supabase Free | ฟรี |
| Railway (quant, sleep เมื่อไม่ใช้) | ฟรี – $5 |
| GitHub Actions | ฟรี (public repo) |
| Gemini API (Google AI Studio) | ฟรีใน free tier (จำกัดจำนวน request ต่อนาที/ต่อวัน) — ตั้ง rate limit ของแอปให้ต่ำกว่าลิมิต |

---

## 15. Risks & Mitigations
| ความเสี่ยง | แนวทาง |
|---|---|
| yfinance ถูกบล็อก/เปลี่ยน format | Provider interface + cache ราคาใน DB + retry/backoff |
| ข้อมูลหุ้นไทยบางตัวขาดหาย | แจ้ง warning, ให้ผู้ใช้กรอกราคาเองได้ |
| Expected returns คลาดเคลื่อนสูง | ใช้ shrinkage, แสดง HRP/Min-Vol เป็นทางเลือก, ขึ้นคำเตือน |
| LLM ตอบเกินขอบเขต (แนะนำซื้อขาย) | System prompt + eval set + output check |
| Scope บาน | ยึด Roadmap, ฟีเจอร์ใหม่ลง backlog เท่านั้น |

---

> การวิเคราะห์นี้เป็นเพียงการรวบรวมข้อมูลเพื่อการศึกษาเท่านั้น ไม่ใช่คำชี้ชวนในการลงทุน ผู้ลงทุนควรศึกษาข้อมูลเพิ่มเติมก่อนตัดสินใจ
