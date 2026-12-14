-- Demo accounts (PLAN.md §12 Phase 8).
--
-- "ทดลองใช้" on the login page signs the visitor in as a Supabase anonymous user and builds a sample
-- portfolio for them: real trades three years back, priced from the stored closes, so every page
-- (holdings, allocation, optimizer, risk, backtest, assistant) has something to show. Each visitor
-- gets their own copy, isolated by the same RLS as everyone else. Anonymous users older than seven
-- days are deleted by the nightly ingest job (cascading to their portfolios); they get 5 assistant
-- messages a day instead of 30. A signed-in user can also add the sample portfolio (onboarding).

alter table public.portfolios add column is_demo boolean not null default false;
comment on column public.portfolios.is_demo is
  'Built by create_demo_portfolio(); not writable by users (no column grant).';

-- Gold is stored in troy ounces; one Thai baht-weight of 96.5% gold (lib/portfolio/gold.ts).
create function private.oz_per_baht_gold()
returns numeric
language sql
immutable
set search_path = ''
as $$ select round(15.244 * 0.965 / 31.1035, 10) $$;
revoke all on function private.oz_per_baht_gold() from public;

-- First stored close on or after a day (within ten days), with its date.
create function private.close_from(p_asset_id uuid, p_from date)
returns table (date date, close numeric)
language sql
stable
set search_path = ''
as $$
  select p.date, p.close from public.prices_daily p
  where p.asset_id = p_asset_id and p.date between p_from and p_from + 10
  order by p.date limit 1
$$;
revoke all on function private.close_from(uuid, date) from public;

/*
 * The caller's sample portfolio, built on first call (returns the same one after that).
 *
 * Three years ago: deposit 600,000 THB and 9,000 USD, buy four SET stocks (100-share lots, 0.157%
 * commission), whole baht-weights of gold, three US stocks and some BTC at that week's closes.
 * Eighteen months later: sell half of PTT, deposit 3,000 USD more and add to VOO. Targets 30 / 35 /
 * 15 / 5 / 15 (Thai / US / gold / crypto / cash), band 5%. Assets without stored prices are left
 * out; with none at all the call fails (P0001) rather than build an empty portfolio.
 */
create function public.create_demo_portfolio()
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_id uuid;
  v_name text := 'พอร์ตตัวอย่าง';
  v_today date := (now() at time zone 'Asia/Bangkok')::date;
  v_start date := ((now() at time zone 'Asia/Bangkok')::date - interval '3 years')::date;
  v_mid date;
  v_fx numeric;
  v_buys int := 0;
  r record;
  px record;
  v_qty numeric;
  v_ptt numeric;
begin
  if v_uid is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  select p.id into v_id from public.portfolios p where p.user_id = v_uid and p.is_demo limit 1;
  if v_id is not null then
    return v_id;
  end if;
  if exists (select 1 from public.portfolios p where p.user_id = v_uid and p.name = v_name) then
    v_name := 'พอร์ตตัวอย่าง (ระบบสร้าง)';
  end if;

  -- Start on a day with an FX rate, so the USD legs have one.
  select f.date, f.rate into v_start, v_fx from public.fx_daily f
  where f.pair = 'USDTHB' and f.date >= v_start order by f.date limit 1;
  if v_start is null then
    raise exception 'no market data yet' using errcode = 'P0001';
  end if;
  v_mid := v_start + 548;

  insert into public.portfolios (user_id, name, description, is_demo, rebalance_band)
  values (
    v_uid, v_name,
    'พอร์ตตัวอย่างจากราคาจริงย้อนหลัง 3 ปี ลองแก้รายการ ตั้งสัดส่วน หรือใช้เครื่องมือได้ตามสบาย',
    true, 0.05
  )
  returning id into v_id;

  insert into public.transactions (portfolio_id, asset_id, type, quantity, price, fx_rate_to_thb, traded_at, note)
  select v_id, a.id, 'deposit', d.amount, 1, case a.currency when 'USD' then v_fx else 1 end,
         (v_start + time '10:00') at time zone 'Asia/Bangkok', 'เงินลงทุนเริ่มต้น'
  from (values ('CASH-THB', 600000::numeric), ('CASH-USD', 9000::numeric)) d(sym, amount)
  join public.assets a on a.provider_symbol = d.sym;

  for r in
    select a.id, a.provider_symbol, a.asset_class, a.currency, b.budget
    from (values
      ('PTT.BK', 120000::numeric), ('CPALL.BK', 110000), ('ADVANC.BK', 90000), ('KBANK.BK', 80000),
      ('GC=F', 130000),
      ('VOO', 3500), ('AAPL', 2000), ('MSFT', 1500), ('BTC-USD', 1500)
    ) b(sym, budget)
    join public.assets a on a.provider_symbol = b.sym
  loop
    select * into px from private.close_from(r.id, v_start + 1);
    continue when px.close is null;
    v_qty := case r.asset_class
      when 'th_equity' then floor(r.budget / px.close / 100) * 100
      when 'gold' then floor(r.budget / (px.close * private.oz_per_baht_gold())) * private.oz_per_baht_gold()
      when 'crypto' then round(r.budget / px.close, 5)
      else floor(r.budget / px.close)
    end;
    continue when v_qty <= 0;
    insert into public.transactions (portfolio_id, asset_id, type, quantity, price, fee, fx_rate_to_thb, traded_at)
    values (
      v_id, r.id, 'buy', v_qty, px.close,
      case r.asset_class when 'th_equity' then round(v_qty * px.close * 0.00157, 2) else 0 end,
      case r.currency when 'USD' then coalesce(
        (select f.rate from public.fx_daily f where f.pair = 'USDTHB' and f.date <= px.date order by f.date desc limit 1),
        v_fx) else 1 end,
      (px.date + time '11:00') at time zone 'Asia/Bangkok'
    );
    v_buys := v_buys + 1;
    if r.provider_symbol = 'PTT.BK' then
      v_ptt := v_qty;
    end if;
  end loop;

  if v_buys = 0 then
    raise exception 'no prices stored for the sample assets' using errcode = 'P0001';
  end if;

  -- Eighteen months on: trim PTT, top up the US side.
  if v_mid < v_today then
    if v_ptt >= 200 then
      select a.id, c.date, c.close into r from public.assets a
      cross join lateral private.close_from(a.id, v_mid) c where a.provider_symbol = 'PTT.BK';
      if r.close is not null then
        insert into public.transactions (portfolio_id, asset_id, type, quantity, price, fee, traded_at, note)
        values (v_id, r.id, 'sell', floor(v_ptt / 200) * 100, r.close,
                round(floor(v_ptt / 200) * 100 * r.close * 0.00157, 2),
                (r.date + time '11:00') at time zone 'Asia/Bangkok', 'ปรับสัดส่วน');
      end if;
    end if;
    select a.id, c.date, c.close into r from public.assets a
    cross join lateral private.close_from(a.id, v_mid) c where a.provider_symbol = 'VOO';
    select f.rate into v_fx from public.fx_daily f where f.pair = 'USDTHB' and f.date <= coalesce(r.date, v_mid)
    order by f.date desc limit 1;
    if r.close is not null and v_fx is not null then
      insert into public.transactions (portfolio_id, asset_id, type, quantity, price, fx_rate_to_thb, traded_at)
      select v_id, a.id, 'deposit', 3000, 1, v_fx, (r.date + time '10:00') at time zone 'Asia/Bangkok'
      from public.assets a where a.provider_symbol = 'CASH-USD';
      insert into public.transactions (portfolio_id, asset_id, type, quantity, price, fx_rate_to_thb, traded_at)
      values (v_id, r.id, 'buy', floor(2800 / r.close), r.close, v_fx, (r.date + time '11:00') at time zone 'Asia/Bangkok');
    end if;
  end if;

  insert into public.target_allocations (portfolio_id, asset_class, target_weight)
  values (v_id, 'th_equity', 0.30), (v_id, 'us_equity', 0.35), (v_id, 'gold', 0.15),
         (v_id, 'crypto', 0.05), (v_id, 'cash', 0.15);

  perform private.sync_auto_dividends(v_id);
  perform private.compute_snapshots(v_id, null);
  return v_id;
end;
$$;
revoke all on function public.create_demo_portfolio() from public, anon;
grant execute on function public.create_demo_portfolio() to authenticated;

-- Nightly (ingest job): anonymous users past their week, with everything they own (cascade).
create function public.purge_expired_demo_users(p_older_than interval default interval '7 days')
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rows integer;
begin
  delete from auth.users u where u.is_anonymous and u.created_at < now() - p_older_than;
  get diagnostics v_rows = row_count;
  return v_rows;
end;
$$;
revoke all on function public.purge_expired_demo_users(interval) from public, anon, authenticated;
grant execute on function public.purge_expired_demo_users(interval) to crux_ingest;

-- ── quotas: anonymous users get 5 assistant messages a day ──────────────────
create or replace function public.use_quota(p_bucket text, p_consume boolean default true)
returns table (allowed boolean, used int, quota int, resets_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_quota int;
  v_start timestamptz;
  v_reset timestamptz;
  v_used int;
begin
  if v_uid is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  case p_bucket
    when 'assistant' then
      v_quota := case when coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) then 5 else 30 end;
      v_start := date_trunc('day', now() at time zone 'Asia/Bangkok') at time zone 'Asia/Bangkok';
      v_reset := v_start + interval '1 day';
    when 'quant' then
      v_quota := 60;
      v_start := date_trunc('hour', now());
      v_reset := v_start + interval '1 hour';
    else
      raise exception 'unknown bucket %', p_bucket using errcode = '22023';
  end case;

  if not p_consume then
    select c.count into v_used from public.usage_counters c
    where c.user_id = v_uid and c.bucket = p_bucket and c.window_start = v_start;
    v_used := coalesce(v_used, 0);
    return query select v_used < v_quota, v_used, v_quota, v_reset;
    return;
  end if;

  delete from public.usage_counters c
  where c.user_id = v_uid and c.bucket = p_bucket and c.window_start < v_start - interval '2 days';

  insert into public.usage_counters as c (user_id, bucket, window_start, count)
  values (v_uid, p_bucket, v_start, 1)
  on conflict (user_id, bucket, window_start)
    do update set count = c.count + 1 where c.count < v_quota
  returning c.count into v_used;

  if v_used is null then
    return query select false, v_quota, v_quota, v_reset;
  else
    return query select true, v_used, v_quota, v_reset;
  end if;
end;
$$;
