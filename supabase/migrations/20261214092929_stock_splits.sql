-- Stock splits (and reverse splits).
--
-- Yahoo reports every close, dividend and adjusted close in today's share units: after a 10-for-1
-- split, a close of 1,000 from last year reads 100. The ingest job keeps the stored history that way
-- (it re-reads an asset's whole history when a new split appears). Transactions stay exactly as the
-- user entered them, in the units of their trade date; everything that counts shares converts them to
-- today's units with the splits that went ex after the trade date:
--   quantity × numerator / denominator, price × denominator / numerator (the cash amount is unchanged).
-- The web app's holdings engine applies the same conversion (lib/portfolio/holdings.ts).

-- ── splits (public market data, like dividends) ─────────────────────────────
create table public.splits (
  asset_id uuid not null references public.assets (id) on delete cascade,
  ex_date date not null,
  -- New shares per old shares: a 10-for-1 split is 10/1, a 1-for-5 reverse split is 1/5.
  numerator integer not null check (numerator > 0),
  denominator integer not null check (denominator > 0),
  source text not null default 'yfinance' check (char_length(source) <= 64),
  primary key (asset_id, ex_date),
  constraint splits_ratio_changes check (numerator <> denominator)
);
comment on table public.splits is 'Stock splits by ex-date; written only by the ingest role.';

alter table public.splits enable row level security;
revoke all on public.splits from anon, authenticated;
grant select on public.splits to authenticated;
grant select, insert, update on public.splits to crux_ingest;
create policy "splits: read" on public.splits for select to authenticated, crux_ingest using (true);
create policy "splits: ingest insert" on public.splits for insert to crux_ingest with check (true);
create policy "splits: ingest update" on public.splits
  for update to crux_ingest using (true) with check (true);

-- Cumulative ratio of the splits that went ex after a trade, as an integer fraction num/den so
-- that a 1-for-3 reverse split of 30 shares gives exactly 10. A trade on the ex-date is already in
-- post-split units. Products of small integers through exp(sum(ln())) are rounded back to integers.
-- Used by the security definer functions; the views below (security invoker, run as the caller, who
-- has no access to schema private) inline the same subquery.
create function private.split_ratio(p_asset_id uuid, p_traded_at timestamptz)
returns table (num numeric, den numeric)
language sql
stable
set search_path = ''
as $$
  select
    coalesce(round(exp(sum(ln(s.numerator::numeric)))), 1),
    coalesce(round(exp(sum(ln(s.denominator::numeric)))), 1)
  from public.splits s
  where s.asset_id = p_asset_id
    and s.ex_date > (p_traded_at at time zone 'Asia/Bangkok')::date
$$;
revoke all on function private.split_ratio(uuid, timestamptz) from public;

-- ── views: shares in today's units ──────────────────────────────────────────
create or replace view public.v_transaction_legs
with (security_invoker = true)
as
select
  t.id as transaction_id,
  t.portfolio_id,
  t.asset_id,
  (t.traded_at at time zone 'Asia/Bangkok')::date as traded_date,
  case t.type
    when 'buy' then round(t.quantity * sf.num / sf.den, 10)
    when 'sell' then -round(t.quantity * sf.num / sf.den, 10)
    when 'deposit' then t.quantity
    when 'withdraw' then -t.quantity
    when 'fee' then -t.quantity
    else 0
  end as quantity
from public.transactions t
cross join lateral (
  select
    coalesce(round(exp(sum(ln(s.numerator::numeric)))), 1) as num,
    coalesce(round(exp(sum(ln(s.denominator::numeric)))), 1) as den
  from public.splits s
  where s.asset_id = t.asset_id
    and s.ex_date > (t.traded_at at time zone 'Asia/Bangkok')::date
) sf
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

-- Before any close exists an asset is valued at its last trade price, also in today's units.
create or replace view public.v_holdings_valued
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
    select
      t.price * sf.den / sf.num as price,
      (t.traded_at at time zone 'Asia/Bangkok')::date as traded_date
    from public.transactions t
    cross join lateral (
      select
        coalesce(round(exp(sum(ln(s.numerator::numeric)))), 1) as num,
        coalesce(round(exp(sum(ln(s.denominator::numeric)))), 1) as den
      from public.splits s
      where s.asset_id = t.asset_id
        and s.ex_date > (t.traded_at at time zone 'Asia/Bangkok')::date
    ) sf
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

-- ── snapshots and automatic dividends count shares in today's units ─────────
-- Same as before except the trade-price fallback (compute_snapshots) and the shares entitled to a
-- dividend (auto_dividend_rows), which Yahoo reports per share in today's units.
create or replace function private.compute_snapshots(p_portfolio_id uuid, p_from date)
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
      select t.price * sf.den / sf.num as price from public.transactions t
      cross join lateral private.split_ratio(t.asset_id, t.traded_at) sf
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

create or replace function private.auto_dividend_rows(p_portfolio_id uuid)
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
      select sum(
        round(t.quantity * sf.num / sf.den, 10) * case t.type when 'buy' then 1 else -1 end
      ) as shares
      from public.transactions t
      cross join lateral private.split_ratio(t.asset_id, t.traded_at) sf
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
