-- Stock splits: transactions stay in the units of their trade date; holdings, snapshots, automatic
-- dividends and the trade-price fallback count shares in today's units.
begin;
create extension if not exists pgtap with schema extensions;

select plan(14);

\set user_a '''aaaaaaaa-0000-4000-8000-0000000000e1'''
\set p      '''22222222-0000-4000-8000-0000000000e1'''

insert into auth.users (id, email) values (:user_a, 'split@example.test');
insert into public.portfolios (id, user_id, name) values (:p, :user_a, 'Splits');

create function pg_temp.asset(sym text) returns uuid language sql stable as $$
  select id from public.assets where provider_symbol = sym
$$;
create function pg_temp.login_as(uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  set local role authenticated;
$$;
create function pg_temp.held(sym text) returns numeric language sql stable as $$
  select quantity from public.v_holdings
  where portfolio_id = '22222222-0000-4000-8000-0000000000e1' and asset_id = pg_temp.asset(sym)
$$;

-- Fixture market data only (a local stack may hold ingested history; all rolled back).
delete from public.splits;
delete from public.dividends;
delete from public.prices_daily where asset_id in (pg_temp.asset('NVDA'), pg_temp.asset('MSFT'));
delete from public.fx_daily where pair = 'USDTHB';
insert into public.fx_daily (pair, date, rate) values ('USDTHB', '2026-06-01', 34.00);
-- As Yahoo reports them after the split: every close and dividend in post-split units.
insert into public.prices_daily (asset_id, date, close, adj_close) values
  (pg_temp.asset('NVDA'), '2026-06-05', 100, 100),
  (pg_temp.asset('NVDA'), '2026-06-12', 105, 105);
insert into public.splits (asset_id, ex_date, numerator, denominator) values
  (pg_temp.asset('NVDA'), '2026-06-10', 10, 1),
  (pg_temp.asset('MSFT'), '2026-07-01', 1, 3);
insert into public.dividends (asset_id, ex_date, amount) values (pg_temp.asset('NVDA'), '2026-09-11', 0.01);

-- ── privileges ──────────────────────────────────────────────────────────────
select ok(not has_table_privilege('authenticated', 'public.splits', 'INSERT'), 'users cannot write splits');
select ok(has_table_privilege('authenticated', 'public.splits', 'SELECT'), 'users can read splits');
select ok(has_table_privilege('crux_ingest', 'public.splits', 'INSERT'), 'ingest role writes splits');
select throws_ok(
  $$ insert into public.splits (asset_id, ex_date, numerator, denominator)
     values ((select id from public.assets where provider_symbol = 'AAPL'), '2026-01-02', 2, 2) $$,
  '23514', null, 'a split must change the share count');

-- ── trades on both sides of a split ─────────────────────────────────────────
select pg_temp.login_as(:user_a);
insert into public.transactions (portfolio_id, asset_id, type, quantity, price, fx_rate_to_thb, traded_at) values
  (:p, pg_temp.asset('CASH-USD'), 'deposit', 30000, 1, 34, '2026-06-01 12:00+07'),
  (:p, pg_temp.asset('NVDA'), 'buy', 10, 1000, 34, '2026-06-03 12:00+07'),  -- before the 10-for-1
  (:p, pg_temp.asset('NVDA'), 'buy', 5, 110, 34, '2026-06-10 12:00+07'),    -- on the ex-date: new units
  (:p, pg_temp.asset('MSFT'), 'buy', 30, 300, 34, '2026-06-03 12:00+07');   -- before the 1-for-3
select public.refresh_portfolio_snapshots(:p);

select is(pg_temp.held('NVDA'), 105::numeric, '10 old shares count as 100 new ones, plus 5 bought on the ex-date');
select is(pg_temp.held('MSFT'), 10::numeric, 'a 1-for-3 reverse split of 30 shares leaves exactly 10');
-- Cash is untouched by the split: 30,000 − 10,000 − 550 − 9,000 + the NVDA dividend
-- (105 × 0.01 = 1.05 − 15% (0.16) = 0.89).
select is(pg_temp.held('CASH-USD'), 10450.89::numeric, 'cash legs keep the amounts as entered');
select is(
  (select quantity from public.transactions
    where portfolio_id = :p and is_auto and asset_id = pg_temp.asset('NVDA')),
  105::numeric, 'dividend entitlement counts shares in post-split units');

-- MSFT has no close: valued at its last trade price, converted to post-split units (300 × 3).
select is(
  (select price from public.v_holdings_valued where portfolio_id = :p and asset_id = pg_temp.asset('MSFT')),
  900::numeric, 'trade-price fallback is in post-split units');

-- 5 Jun, before the split: 100 (new units) × 100 × 34 for NVDA, plus 30 → 10 MSFT × 900 × 34.
select is(
  (select (by_class ->> 'us_equity')::numeric from public.portfolio_snapshots
    where portfolio_id = :p and date = '2026-06-05'),
  646000.00::numeric, 'snapshots before the split value today''s units at split-adjusted closes');
select is(
  (select (by_class ->> 'us_equity')::numeric from public.portfolio_snapshots
    where portfolio_id = :p and date = '2026-06-12'),
  680850.00::numeric, 'snapshots after the split: 105 × 105 × 34 + MSFT');

-- Selling everything in post-split units closes the position.
insert into public.transactions (portfolio_id, asset_id, type, quantity, price, fx_rate_to_thb, traded_at) values
  (:p, pg_temp.asset('NVDA'), 'sell', 105, 120, 34, '2026-10-01 12:00+07');
select is(pg_temp.held('NVDA'), null, 'a sale of all post-split shares closes the position');

-- The transaction itself is stored as entered.
select is(
  (select quantity from public.transactions
    where portfolio_id = :p and asset_id = pg_temp.asset('NVDA') and type = 'buy' and price = 1000),
  10::numeric, 'the stored trade keeps its original quantity');

reset role;
-- A split recorded later re-counts every earlier trade (here a second 2-for-1 on NVDA).
insert into public.splits (asset_id, ex_date, numerator, denominator) values (pg_temp.asset('NVDA'), '2026-11-02', 2, 1);
select pg_temp.login_as(:user_a);
select is(
  (select l.quantity from public.v_transaction_legs l
    join public.transactions t on t.id = l.transaction_id and l.asset_id = t.asset_id
    where t.portfolio_id = :p and t.type = 'buy' and t.price = 1000),
  200::numeric, 'later splits apply to every earlier trade (10 × 10 × 2)');

select * from finish();
rollback;
