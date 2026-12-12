-- Automatic cash dividends (PLAN.md §5.2): the ingest job stores each asset's per-share dividends
-- by ex-date; every portfolio that held the asset the day before the ex-date gets a dividend
-- transaction (is_auto) after withholding tax. Users cannot write those rows; they are rebuilt
-- whenever the portfolio's buys/sells change or new dividends arrive.

-- ── dividends (public market data, like prices_daily) ──────────────────────
create table public.dividends (
  asset_id uuid not null references public.assets (id) on delete cascade,
  ex_date date not null,
  -- Per share, in the asset's currency, before withholding tax.
  amount numeric(28, 10) not null check (amount > 0),
  source text not null default 'yfinance' check (char_length(source) <= 64),
  primary key (asset_id, ex_date)
);
comment on table public.dividends is 'Cash dividends per share by ex-date; written only by the ingest role.';

-- First date the provider's dividend history was fetched from; null = never (see backfill-dividends).
alter table public.assets add column dividends_from date;

alter table public.dividends enable row level security;
revoke all on public.dividends from anon, authenticated;
grant select on public.dividends to authenticated;
grant select, insert, update on public.dividends to crux_ingest;
create policy "dividends: read" on public.dividends for select to authenticated, crux_ingest using (true);
create policy "dividends: ingest insert" on public.dividends for insert to crux_ingest with check (true);
create policy "dividends: ingest update" on public.dividends
  for update to crux_ingest using (true) with check (true);

-- ── auto dividend transactions ──────────────────────────────────────────────
-- quantity = shares entitled, price = dividend per share (gross), amount = cash after tax.
alter table public.transactions add column is_auto boolean not null default false;
alter table public.transactions drop constraint transactions_dividend;
alter table public.transactions add constraint transactions_dividend
  check (type <> 'dividend' or amount > 0);
alter table public.transactions add constraint transactions_auto_is_dividend
  check (not is_auto or type = 'dividend');
create unique index transactions_auto_dividend_key
  on public.transactions (portfolio_id, asset_id, traded_at) where is_auto;

-- Users may read auto rows but never insert, change or delete them.
drop policy "transactions: insert own" on public.transactions;
drop policy "transactions: update own" on public.transactions;
drop policy "transactions: delete own" on public.transactions;
create policy "transactions: insert own" on public.transactions
  for insert to authenticated
  with check (not is_auto and exists (
    select 1 from public.portfolios p
    where p.id = portfolio_id and p.user_id = (select auth.uid())
  ));
create policy "transactions: update own" on public.transactions
  for update to authenticated
  using (not is_auto and exists (
    select 1 from public.portfolios p
    where p.id = portfolio_id and p.user_id = (select auth.uid())
  ))
  with check (not is_auto and exists (
    select 1 from public.portfolios p
    where p.id = portfolio_id and p.user_id = (select auth.uid())
  ));
create policy "transactions: delete own" on public.transactions
  for delete to authenticated
  using (not is_auto and exists (
    select 1 from public.portfolios p
    where p.id = portfolio_id and p.user_id = (select auth.uid())
  ));

-- Withholding tax for a Thai-resident individual: SET dividends 10%; US dividends 15% under the
-- Thailand–US tax treaty (W-8BEN on file at the broker). Other classes pay no cash dividends.
create function private.dividend_withholding_rate(p_class public.asset_class)
returns numeric
language sql
immutable
set search_path = ''
as $$
  select case p_class when 'th_equity' then 0.10 when 'us_equity' then 0.15 else 0 end::numeric
$$;
revoke all on function private.dividend_withholding_rate(public.asset_class) from public;

-- The dividend rows a portfolio should have: one per ex-date (up to today) on which it held shares
-- bought or sold on earlier days (a buy on the ex-date itself is not entitled). Cash is rounded
-- to 2 decimals the way brokers pay it: gross, minus tax, each rounded.
create function private.auto_dividend_rows(p_portfolio_id uuid)
returns table (asset_id uuid, ex_date date, shares numeric, per_share numeric, net numeric, fx numeric)
language sql
stable
security definer
set search_path = ''
as $$
  select e.asset_id, e.ex_date, e.shares, e.per_share, e.net, e.fx
  from (
    select
      d.asset_id,
      d.ex_date,
      h.shares,
      d.amount as per_share,
      round(h.shares * d.amount, 2)
        - round(h.shares * d.amount * private.dividend_withholding_rate(a.asset_class), 2) as net,
      case when a.currency = 'THB' then 1::numeric else coalesce(fx.rate, fx_next.rate) end as fx
    from public.dividends d
    join public.assets a on a.id = d.asset_id
    cross join lateral (
      select sum(case t.type when 'buy' then t.quantity else -t.quantity end) as shares
      from public.transactions t
      where t.portfolio_id = p_portfolio_id
        and t.asset_id = d.asset_id
        and t.type in ('buy', 'sell')
        and (t.traded_at at time zone 'Asia/Bangkok')::date < d.ex_date
    ) h
    left join lateral (
      select f.rate from public.fx_daily f
      where f.pair = a.currency || 'THB' and f.date <= d.ex_date
      order by f.date desc limit 1
    ) fx on a.currency <> 'THB'
    left join lateral (
      select f.rate from public.fx_daily f
      where f.pair = a.currency || 'THB' and f.date > d.ex_date
      order by f.date asc limit 1
    ) fx_next on a.currency <> 'THB' and fx.rate is null
    where d.ex_date <= (now() at time zone 'Asia/Bangkok')::date
      and d.asset_id in (
        select t.asset_id from public.transactions t
        where t.portfolio_id = p_portfolio_id and t.type = 'buy'
      )
  ) e
  where e.shares > 0 and e.net > 0 and e.fx is not null
$$;
revoke all on function private.auto_dividend_rows(uuid) from public;

-- Bring a portfolio's auto dividend rows in line with auto_dividend_rows: drop the rows that
-- changed or no longer apply, add the missing ones. Returns the earliest date touched (or null),
-- so the caller can rebuild snapshots from there.
create function private.sync_auto_dividends(p_portfolio_id uuid)
returns date
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_removed date;
  v_added date;
begin
  with
  wanted as materialized (select * from private.auto_dividend_rows(p_portfolio_id)),
  removed as (
    delete from public.transactions t
    where t.portfolio_id = p_portfolio_id
      and t.is_auto
      and not exists (
        select 1 from wanted w
        where w.asset_id = t.asset_id
          and w.ex_date = (t.traded_at at time zone 'Asia/Bangkok')::date
          and w.shares = t.quantity
          and w.per_share = t.price
          and w.net = t.amount
          and w.fx = t.fx_rate_to_thb
      )
    returning (t.traded_at at time zone 'Asia/Bangkok')::date as d
  )
  select min(d) into v_removed from removed;

  with added as (
    insert into public.transactions
      (portfolio_id, asset_id, type, quantity, price, fee, amount, fx_rate_to_thb, traded_at, is_auto)
    select
      p_portfolio_id, w.asset_id, 'dividend', w.shares, w.per_share, 0, w.net, w.fx,
      (w.ex_date + time '12:00') at time zone 'Asia/Bangkok', true
    from private.auto_dividend_rows(p_portfolio_id) w
    where not exists (
      select 1 from public.transactions t
      where t.portfolio_id = p_portfolio_id
        and t.is_auto
        and t.asset_id = w.asset_id
        and t.traded_at = (w.ex_date + time '12:00') at time zone 'Asia/Bangkok'
    )
    returning (traded_at at time zone 'Asia/Bangkok')::date as d
  )
  select min(d) into v_added from added;

  return least(v_removed, v_added); -- least() skips nulls
end;
$$;
revoke all on function private.sync_auto_dividends(uuid) from public;

-- ── the refresh entry points now sync dividends first ───────────────────────
create or replace function public.refresh_portfolio_snapshots(p_portfolio_id uuid, p_from date default null)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_changed date;
begin
  if not exists (
    select 1 from public.portfolios p
    where p.id = p_portfolio_id and p.user_id = (select auth.uid())
  ) then
    raise exception 'portfolio not found' using errcode = '42501';
  end if;
  v_changed := private.sync_auto_dividends(p_portfolio_id);
  return private.compute_snapshots(
    p_portfolio_id,
    case when p_from is null then null else least(p_from, v_changed) end
  );
end;
$$;

create or replace function public.refresh_snapshots_since(p_from date)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_changed date;
  v_total integer := 0;
begin
  for v_id in select distinct t.portfolio_id from public.transactions t loop
    v_changed := private.sync_auto_dividends(v_id);
    v_total := v_total + private.compute_snapshots(v_id, least(p_from, v_changed));
  end loop;
  return v_total;
end;
$$;

create or replace function public.refresh_snapshots_for_asset(p_asset_id uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row record;
  v_changed date;
  v_total integer := 0;
begin
  for v_row in
    select t.portfolio_id, min((t.traded_at at time zone 'Asia/Bangkok')::date) as first_date
    from public.transactions t where t.asset_id = p_asset_id and not t.is_auto group by t.portfolio_id
  loop
    v_changed := private.sync_auto_dividends(v_row.portfolio_id);
    v_total := v_total + private.compute_snapshots(v_row.portfolio_id, least(v_row.first_date, v_changed));
  end loop;
  return v_total;
end;
$$;
