# Crux — Project rules

- อ่าน PLAN.md ก่อนเริ่มงาน และทำทีละ Phase เท่านั้น
- ทุก feature ต้องมี test และผ่าน CI ก่อนถือว่าเสร็จ
- ห้ามใช้ float กับจำนวนเงินฝั่งบัญชี (ใช้ numeric/Decimal — TS: `decimal.js`, Python: `Decimal`)
- ตัวเลขแสดงผลผ่าน `apps/web/lib/format` เท่านั้น (คอมมาหลักพัน, ทศนิยม 2 ตำแหน่ง) และใส่ class `num` (tabular-nums)
- สีและ spacing ใช้ design tokens เท่านั้น (`apps/web/app/tokens.css` → Tailwind classes เช่น `text-gain`, `bg-ac-gold`) ห้าม hard-code hex
  - แก้ tokens แล้วต้องรัน `pnpm --filter web check:contrast` ให้ผ่าน
- ตัวอักษรใช้ type roles (`type-h1` … `type-caption`, `type-kpi`) และ density tokens (`h-row`, `h-control`) ตาม PLAN.md §8.3 — ดูตัวอย่างที่ `/design`
- Secrets อยู่ใน .env (ไม่ commit) — มี `.env.example`
- ทุกหน้าที่แสดงผลวิเคราะห์ต้องมี `<Disclaimer />` (`components/common/Disclaimer.tsx`)
- ห้ามเขียนข้อความในระบบที่แนะนำให้ซื้อ/ขาย/ถือหลักทรัพย์
- Migration ใหม่ทุกครั้งที่แก้ schema (ห้ามแก้ migration เก่า)
- ห้ามใช้ข้อมูล โค้ด หรือ data feed ของบริษัทที่ทำงานอยู่ — ใช้แหล่งข้อมูลสาธารณะเท่านั้น
- จบแต่ละ Phase: สรุปสิ่งที่ทำ + ติ๊ก checklist ใน PLAN.md §12 + commit

## Next.js 16.5 notes
- เวอร์ชันนี้มี breaking changes — อ่าน `apps/web/node_modules/next/dist/docs/` ก่อนใช้ API ที่ไม่แน่ใจ
- เปิด `cacheComponents` + `partialPrefetching` อยู่: Route Handler ที่ต้องรันทุก request ให้ `await connection()`
- `middleware` เปลี่ยนชื่อเป็น `proxy`

## Layout
```
apps/web/          Next.js (App Router) — UI + BFF (/api/*)
services/quant/    FastAPI quant service (uv, Python 3.12)
supabase/          migrations + seed
.github/workflows/ CI
```

## Commands
```bash
# web (from repo root)
pnpm dev                              # next dev
pnpm lint && pnpm typecheck && pnpm test && pnpm build
pnpm --filter web check:contrast      # WCAG AA check of design tokens

# quant
cd services/quant
uv run uvicorn app.main:app --reload  # http://127.0.0.1:8000 (needs .env, see .env.example)
uv run ruff check . && uv run ruff format --check . && uv run mypy app && uv run pytest

# supabase
supabase start                        # local stack (Docker)
supabase migration new <name>
supabase db push                      # apply to linked cloud project
```
