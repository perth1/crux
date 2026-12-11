-- Phase 2 — assets catalog, daily prices + FX, transactions, holdings views, daily snapshots
-- (PLAN.md §5.2–5.4). The catalog rows are in the next migration.

-- ── enums ───────────────────────────────────────────────────────────────────
create type public.asset_class as enum ('th_equity', 'us_equity', 'gold', 'crypto', 'cash');
create type public.txn_type as enum ('buy', 'sell', 'dividend', 'deposit', 'withdraw', 'fee');

-- ── assets (global catalog, not owned by any user) ──────────────────────────
create table public.assets (
  id uuid primary key default gen_random_uuid(),
  provider_symbol text not null unique
    check (provider_symbol = btrim(provider_symbol) and char_length(provider_symbol) between 1 and 32),
  display_symbol text not null check (char_length(display_symbol) between 1 and 32),
  name text not null check (char_length(name) between 1 and 200),
  asset_class public.asset_class not null,
  -- Currency the price is stored in. Gold is stored in THB per troy ounce
  -- (provider USD/oz × USDTHB at ingest, PLAN.md §6.5) so Thai investors settle it in baht.
  currency char(3) not null check (currency in ('THB', 'USD')),
  exchange text check (exchange is null or char_length(exchange) <= 16),
  is_active boolean not null default true,
  -- First date of stored price history; null until the asset has been backfilled.
  backfilled_from date,
  created_at timestamptz not null default now(),
  constraint assets_cash_symbol check ((asset_class = 'cash') = (provider_symbol = 'CASH-' || currency)),
  constraint assets_class_currency check (
    case asset_class
      when 'th_equity' then currency = 'THB'
      when 'gold' then currency = 'THB'
      when 'us_equity' then currency = 'USD'
      when 'crypto' then currency = 'USD'
      else true
    end
  )
);
comment on table public.assets is 'Global asset catalog; written only by the ingest role.';
create index assets_display_symbol_idx on public.assets (lower(display_symbol) text_pattern_ops);

-- ── prices + FX ─────────────────────────────────────────────────────────────
create table public.prices_daily (
  asset_id uuid not null references public.assets (id) on delete cascade,
  date date not null,
  close numeric(28, 10) not null check (close > 0),
  adj_close numeric(28, 10) not null check (adj_close > 0),
  source text not null default 'yfinance' check (char_length(source) <= 64),
  primary key (asset_id, date)
);

create table public.fx_daily (
  pair text not null check (pair ~ '^[A-Z]{6}$'), -- 'USDTHB'
  date date not null,
  rate numeric(18, 8) not null check (rate > 0),
  primary key (pair, date)
);

-- ── transactions ────────────────────────────────────────────────────────────
-- Cash is an asset (CASH-THB / CASH-USD). Buy, sell and dividend move cash in the asset's
-- currency implicitly: the cash leg is derived in v_transaction_legs, never stored twice.
create table public.transactions (
  id uuid primary key default gen_random_uuid(),
  portfolio_id uuid not null references public.portfolios (id) on delete cascade,
  asset_id uuid not null references public.assets (id),
  type public.txn_type not null,
  quantity numeric(28, 10) not null default 0 check (quantity >= 0),
  price numeric(28, 10) not null default 0 check (price >= 0), -- in the asset's currency
  fee numeric(28, 10) not null default 0 check (fee >= 0), -- in the asset's currency
  amount numeric(28, 10) not null default 0 check (amount >= 0), -- dividend cash, after tax
  fx_rate_to_thb numeric(18, 8) not null default 1 check (fx_rate_to_thb > 0),
  traded_at timestamptz not null,
  note text check (note is null or char_length(note) <= 280),
  created_at timestamptz not null default now(),
  constraint transactions_trade_quantity check (type not in ('buy', 'sell') or quantity > 0),
  constraint transactions_cash_quantity check (type not in ('deposit', 'withdraw', 'fee') or quantity > 0),
  constraint transactions_dividend check (type <> 'dividend' or (amount > 0 and quantity = 0))
);
create index transactions_portfolio_traded_idx on public.transactions (portfolio_id, traded_at);
create index transactions_asset_id_idx on public.transactions (asset_id);

-- Rules that need the asset row (a check constraint cannot read another table).
create function public.transactions_validate()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_class public.asset_class;
  v_currency char(3);
begin
  select a.asset_class, a.currency into v_class, v_currency
  from public.assets a where a.id = new.asset_id;

  if v_class = 'cash' then
    if new.type not in ('deposit', 'withdraw', 'fee') then
      raise exception 'transactions: % needs a non-cash asset', new.type using errcode = '23514';
    end if;
    new.price := 1;
  elsif new.type not in ('buy', 'sell', 'dividend') then
    raise exception 'transactions: % needs a cash asset', new.type using errcode = '23514';
  end if;

  if v_currency = 'THB' then
    new.fx_rate_to_thb := 1;
  end if;
  return new;
end;
$$;

create trigger transactions_validate
  before insert or update on public.transactions
  for each row execute function public.transactions_validate();

-- ── snapshots ───────────────────────────────────────────────────────────────
create table public.portfolio_snapshots (
  portfolio_id uuid not null references public.portfolios (id) on delete cascade,
  date date not null,
  total_value_thb numeric(28, 4) not null,
  by_class jsonb not null, -- {"th_equity": 120000.00, ...}
  primary key (portfolio_id, date)
);

-- ── views ───────────────────────────────────────────────────────────────────
-- One row per quantity change: the asset leg, plus the implicit cash leg of buy/sell/dividend.
-- security_invoker: the caller's RLS on transactions applies.
create view public.v_transaction_legs
with (security_invoker = true)
as
select
  t.id as transaction_id,
  t.portfolio_id,
  t.asset_id,
  (t.traded_at at time zone 'Asia/Bangkok')::date as traded_date,
  case t.type
    when 'buy' then t.quantity
    when 'sell' then -t.quantity
    when 'deposit' then t.quantity
    when 'withdraw' then -t.quantity
    when 'fee' then -t.quantity
    else 0
  end as quantity
from public.transactions t
where t.type <> 'dividend'
union all
select
  t.id,
  t.portfolio_id,
  c.id,
  (t.traded_at at time zone 'Asia/Bangkok')::date,
  case t.type
    when 'buy' then -(t.quantity * t.price + t.fee)
    when 'sell' then t.quantity * t.price - t.fee
    else t.amount - t.fee -- dividend
  end
from public.transactions t
join public.assets a on a.id = t.asset_id
join public.assets c on c.provider_symbol = 'CASH-' || a.currency
where t.type in ('buy', 'sell', 'dividend');

create view public.v_holdings
with (security_invoker = true)
as
select l.portfolio_id, l.asset_id, sum(l.quantity) as quantity
from public.v_transaction_legs l
group by l.portfolio_id, l.asset_id
having sum(l.quantity) <> 0;

-- Latest close (or, before any close exists, the last trade price) × latest FX.
create view public.v_holdings_valued
with (security_invoker = true)
as
with priced as (
  select
    h.portfolio_id,
    h.asset_id,
    a.provider_symbol,
    a.display_symbol,
    a.name,
    a.asset_class,
    a.currency,
    h.quantity,
    case when a.asset_class = 'cash' then 1::numeric else coalesce(px.close, tp.price) end as price,
    case when a.asset_class = 'cash' then null else coalesce(px.date, tp.traded_date) end as price_date,
    (a.asset_class <> 'cash' and px.close is null) as price_is_trade,
    case when a.currency = 'THB' then 1::numeric else fx.rate end as fx_rate,
    fx.date as fx_date
  from public.v_holdings h
  join public.assets a on a.id = h.asset_id
  left join lateral (
    select p.date, p.close
    from public.prices_daily p
    where p.asset_id = h.asset_id
    order by p.date desc
    limit 1
  ) px on a.asset_class <> 'cash'
  left join lateral (
    select t.price, (t.traded_at at time zone 'Asia/Bangkok')::date as traded_date
    from public.transactions t
    where t.portfolio_id = h.portfolio_id and t.asset_id = h.asset_id and t.type in ('buy', 'sell')
    order by t.traded_at desc, t.created_at desc
    limit 1
  ) tp on a.asset_class <> 'cash'
  left join lateral (
    select f.date, f.rate
    from public.fx_daily f
    where f.pair = a.currency || 'THB'
    order by f.date desc
    limit 1
  ) fx on a.currency <> 'THB'
)
select
  priced.*,
  priced.quantity * priced.price * priced.fx_rate as market_value_thb,
  priced.quantity * priced.price * priced.fx_rate
    / nullif(sum(priced.quantity * priced.price * priced.fx_rate) over (partition by priced.portfolio_id), 0)
    as weight
from priced;

-- ── snapshot computation ────────────────────────────────────────────────────
-- Lives in a schema the API does not expose; callers go through the gated wrappers below.
create schema if not exists private;
revoke all on schema private from public;

-- Rebuild daily snapshots of one portfolio from p_from (clamped to its first transaction) to today
-- (Asia/Bangkok). Close and FX carry forward over holidays; a day before an asset's first close
-- uses its latest trade price on or before that day.
create function private.compute_snapshots(p_portfolio_id uuid, p_from date)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_today date := (now() at time zone 'Asia/Bangkok')::date;
  v_first date;
  v_start date;
  v_rows integer;
begin
  select min(l.traded_date) into v_first
  from public.v_transaction_legs l where l.portfolio_id = p_portfolio_id;

  delete from public.portfolio_snapshots s
  where s.portfolio_id = p_portfolio_id
    and (s.date >= coalesce(p_from, v_first) or v_first is null or s.date < v_first);

  if v_first is null then
    return 0;
  end if;
  v_start := greatest(coalesce(p_from, v_first), v_first);

  with
  legs as (
    select l.asset_id, l.traded_date, l.quantity
    from public.v_transaction_legs l where l.portfolio_id = p_portfolio_id
  ),
  days as (
    select d::date as date from generate_series(v_start, v_today, interval '1 day') d
  ),
  opening as (
    select asset_id, sum(quantity) as quantity from legs where traded_date < v_start group by asset_id
  ),
  deltas as (
    select asset_id, traded_date as date, sum(quantity) as quantity
    from legs where traded_date >= v_start group by asset_id, traded_date
  ),
  pos as (
    select
      ai.asset_id,
      d.date,
      coalesce(o.quantity, 0)
        + sum(coalesce(dl.quantity, 0)) over (partition by ai.asset_id order by d.date) as quantity
    from (select distinct asset_id from legs) ai
    cross join days d
    left join deltas dl on dl.asset_id = ai.asset_id and dl.date = d.date
    left join opening o on o.asset_id = ai.asset_id
  ),
  valued as (
    select
      pos.date,
      a.asset_class,
      pos.quantity
        * case when a.asset_class = 'cash' then 1 else coalesce(px.close, tp.price) end
        * case when a.currency = 'THB' then 1 else coalesce(fx.rate, fx_next.rate) end as value
    from pos
    join public.assets a on a.id = pos.asset_id
    left join lateral (
      select p.close from public.prices_daily p
      where p.asset_id = pos.asset_id and p.date <= pos.date
      order by p.date desc limit 1
    ) px on a.asset_class <> 'cash'
    left join lateral (
      select t.price from public.transactions t
      where t.portfolio_id = p_portfolio_id and t.asset_id = pos.asset_id
        and t.type in ('buy', 'sell')
        and (t.traded_at at time zone 'Asia/Bangkok')::date <= pos.date
      order by t.traded_at desc, t.created_at desc limit 1
    ) tp on a.asset_class <> 'cash' and px.close is null
    left join lateral (
      select f.rate from public.fx_daily f
      where f.pair = a.currency || 'THB' and f.date <= pos.date
      order by f.date desc limit 1
    ) fx on a.currency <> 'THB'
    left join lateral (
      select f.rate from public.fx_daily f
      where f.pair = a.currency || 'THB' and f.date > pos.date
      order by f.date asc limit 1
    ) fx_next on a.currency <> 'THB' and fx.rate is null
    where pos.quantity <> 0
  ),
  by_class as (
    select date, asset_class, sum(value) as value
    from valued where value is not null
    group by date, asset_class
  )
  insert into public.portfolio_snapshots (portfolio_id, date, total_value_thb, by_class)
  select
    p_portfolio_id,
    d.date,
    round(coalesce(sum(bc.value), 0), 4),
    coalesce(
      jsonb_object_agg(bc.asset_class, round(bc.value, 2)) filter (where bc.asset_class is not null),
      '{}'::jsonb
    )
  from days d
  left join by_class bc on bc.date = d.date
  group by d.date;

  get diagnostics v_rows = row_count;
  return v_rows;
end;
$$;
revoke all on function private.compute_snapshots(uuid, date) from public;

-- Called by the web after a transaction is written (RLS-equivalent ownership check).
create function public.refresh_portfolio_snapshots(p_portfolio_id uuid, p_from date default null)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.portfolios p
    where p.id = p_portfolio_id and p.user_id = (select auth.uid())
  ) then
    raise exception 'portfolio not found' using errcode = '42501';
  end if;
  return private.compute_snapshots(p_portfolio_id, p_from);
end;
$$;

-- Called by the ingest job after new prices land: every portfolio with transactions.
create function public.refresh_snapshots_since(p_from date)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_total integer := 0;
begin
  for v_id in select distinct t.portfolio_id from public.transactions t loop
    v_total := v_total + private.compute_snapshots(v_id, p_from);
  end loop;
  return v_total;
end;
$$;

-- Called by the ingest job after an asset's history is backfilled.
create function public.refresh_snapshots_for_asset(p_asset_id uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row record;
  v_total integer := 0;
begin
  for v_row in
    select t.portfolio_id, min((t.traded_at at time zone 'Asia/Bangkok')::date) as first_date
    from public.transactions t where t.asset_id = p_asset_id group by t.portfolio_id
  loop
    v_total := v_total + private.compute_snapshots(v_row.portfolio_id, v_row.first_date);
  end loop;
  return v_total;
end;
$$;

revoke execute on function public.refresh_portfolio_snapshots(uuid, date) from public, anon;
revoke execute on function public.refresh_snapshots_since(date) from public, anon, authenticated;
revoke execute on function public.refresh_snapshots_for_asset(uuid) from public, anon, authenticated;
grant execute on function public.refresh_portfolio_snapshots(uuid, date) to authenticated;

-- ── ingest role ─────────────────────────────────────────────────────────────
-- The quant service's ingest job connects as crux_ingest: it may write the catalog and prices and
-- trigger snapshot refreshes, but cannot read any user table directly. The password is set outside
-- the repo (`alter role crux_ingest with login password '…'`); local dev sets one in seed.sql.
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'crux_ingest') then
    create role crux_ingest nologin noinherit;
  end if;
end;
$$;
grant usage on schema public to crux_ingest;
grant select, insert, update on public.assets, public.prices_daily, public.fx_daily to crux_ingest;
grant execute on function public.refresh_snapshots_since(date) to crux_ingest;
grant execute on function public.refresh_snapshots_for_asset(uuid) to crux_ingest;

-- ── privileges ──────────────────────────────────────────────────────────────
revoke all on public.assets, public.prices_daily, public.fx_daily, public.transactions,
  public.portfolio_snapshots from anon, authenticated;
revoke all on public.v_transaction_legs, public.v_holdings, public.v_holdings_valued
  from anon, authenticated;

grant select on public.assets, public.prices_daily, public.fx_daily to authenticated;
grant select, insert, delete on public.transactions to authenticated;
grant update (asset_id, type, quantity, price, fee, amount, fx_rate_to_thb, traded_at, note)
  on public.transactions to authenticated;
grant select on public.portfolio_snapshots to authenticated;
grant select on public.v_transaction_legs, public.v_holdings, public.v_holdings_valued to authenticated;

-- ── row level security ──────────────────────────────────────────────────────
alter table public.assets enable row level security;
alter table public.prices_daily enable row level security;
alter table public.fx_daily enable row level security;
alter table public.transactions enable row level security;
alter table public.portfolio_snapshots enable row level security;

create policy "assets: read" on public.assets for select to authenticated, crux_ingest using (true);
create policy "assets: ingest insert" on public.assets for insert to crux_ingest with check (true);
create policy "assets: ingest update" on public.assets for update to crux_ingest using (true) with check (true);

create policy "prices: read" on public.prices_daily for select to authenticated, crux_ingest using (true);
create policy "prices: ingest insert" on public.prices_daily for insert to crux_ingest with check (true);
create policy "prices: ingest update" on public.prices_daily for update to crux_ingest using (true) with check (true);

create policy "fx: read" on public.fx_daily for select to authenticated, crux_ingest using (true);
create policy "fx: ingest insert" on public.fx_daily for insert to crux_ingest with check (true);
create policy "fx: ingest update" on public.fx_daily for update to crux_ingest using (true) with check (true);

create policy "transactions: read own" on public.transactions
  for select to authenticated
  using (exists (
    select 1 from public.portfolios p
    where p.id = portfolio_id and p.user_id = (select auth.uid())
  ));
create policy "transactions: insert own" on public.transactions
  for insert to authenticated
  with check (exists (
    select 1 from public.portfolios p
    where p.id = portfolio_id and p.user_id = (select auth.uid())
  ));
create policy "transactions: update own" on public.transactions
  for update to authenticated
  using (exists (
    select 1 from public.portfolios p
    where p.id = portfolio_id and p.user_id = (select auth.uid())
  ))
  with check (exists (
    select 1 from public.portfolios p
    where p.id = portfolio_id and p.user_id = (select auth.uid())
  ));
create policy "transactions: delete own" on public.transactions
  for delete to authenticated
  using (exists (
    select 1 from public.portfolios p
    where p.id = portfolio_id and p.user_id = (select auth.uid())
  ));

create policy "snapshots: read own" on public.portfolio_snapshots
  for select to authenticated
  using (exists (
    select 1 from public.portfolios p
    where p.id = portfolio_id and p.user_id = (select auth.uid())
  ));
