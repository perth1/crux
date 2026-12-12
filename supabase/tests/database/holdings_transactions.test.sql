-- Phase 2 (PLAN.md §12): transactions stay private to their owner, and the THB valuation in
-- v_holdings_valued matches a hand calculation for a Thai stock, a US stock and gold.
-- Runs on a throwaway local database: `supabase test db` (CI job `db`).
begin;
create extension if not exists pgtap with schema extensions;

select plan(39);

-- ── fixtures (as postgres) ─────────────────────────────────────────────────
\set user_a '''aaaaaaaa-0000-4000-8000-000000000001'''
\set user_b '''bbbbbbbb-0000-4000-8000-000000000002'''
\set p_th   '''11111111-0000-4000-8000-000000000001'''
\set p_us   '''11111111-0000-4000-8000-000000000002'''
\set p_gold '''11111111-0000-4000-8000-000000000003'''
\set p_cash '''11111111-0000-4000-8000-000000000004'''

insert into auth.users (id, email) values (:user_a, 'a@example.test'), (:user_b, 'b@example.test');
insert into public.portfolios (id, user_id, name) values
  (:p_th, :user_a, 'Thai'), (:p_us, :user_a, 'US'), (:p_gold, :user_a, 'Gold'), (:p_cash, :user_a, 'Cash flow');

create function pg_temp.asset(sym text) returns uuid language sql stable as $$
  select id from public.assets where provider_symbol = sym
$$;

-- Fixture prices. Gold is stored in THB per troy ounce: 3,753.40 USD/oz × 33.90 = 127,240.26.
-- Start from fixture market data only (a local stack may hold ingested history; all rolled back).
delete from public.prices_daily where asset_id in (pg_temp.asset('PTT.BK'), pg_temp.asset('AAPL'), pg_temp.asset('GC=F'));
delete from public.fx_daily where pair = 'USDTHB';
delete from public.dividends;
insert into public.prices_daily (asset_id, date, close, adj_close) values
  (pg_temp.asset('PTT.BK'), '2026-12-10', 37.00, 37.00),
  (pg_temp.asset('PTT.BK'), '2026-12-11', 37.80, 37.80),
  (pg_temp.asset('AAPL'), '2026-12-11', 338.65, 338.65),
  (pg_temp.asset('GC=F'), '2026-12-11', 127240.26, 127240.26);
insert into public.fx_daily (pair, date, rate) values ('USDTHB', '2026-12-01', 34.00), ('USDTHB', '2026-12-11', 33.90);

create function pg_temp.login_as(uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  set local role authenticated;
$$;

-- ── schema guarantees ──────────────────────────────────────────────────────
select ok((select relrowsecurity from pg_class where oid = 'public.transactions'::regclass), 'RLS on transactions');
select ok((select relrowsecurity from pg_class where oid = 'public.portfolio_snapshots'::regclass), 'RLS on snapshots');
select ok((select relrowsecurity from pg_class where oid = 'public.prices_daily'::regclass), 'RLS on prices');
select ok(not has_table_privilege('authenticated', 'public.prices_daily', 'INSERT'), 'users cannot write prices');
select ok(not has_table_privilege('authenticated', 'public.assets', 'INSERT'), 'users cannot write the catalog');
select ok(not has_table_privilege('authenticated', 'public.portfolio_snapshots', 'INSERT'), 'users cannot write snapshots directly');
select ok(not has_table_privilege('anon', 'public.v_holdings_valued', 'SELECT'), 'anon cannot read holdings');
select ok(not has_function_privilege('authenticated', 'public.refresh_snapshots_since(date)', 'EXECUTE'), 'users cannot refresh every portfolio');
select ok(not has_table_privilege('crux_ingest', 'public.transactions', 'SELECT'), 'ingest role cannot read transactions');
select ok(not has_table_privilege('crux_ingest', 'public.portfolios', 'SELECT'), 'ingest role cannot read portfolios');
select ok(has_function_privilege('crux_ingest', 'public.refresh_snapshots_since(date)', 'EXECUTE'), 'ingest role can refresh snapshots');

-- ── user A records transactions ────────────────────────────────────────────
select pg_temp.login_as(:user_a);

-- Case 1, Thai stock: deposit 50,000 → buy 1,000 PTT @ 35.50, fee 39.76.
insert into public.transactions (portfolio_id, asset_id, type, quantity, traded_at) values
  (:p_th, pg_temp.asset('CASH-THB'), 'deposit', 50000, '2026-12-01 09:00+07');
insert into public.transactions (portfolio_id, asset_id, type, quantity, price, fee, traded_at) values
  (:p_th, pg_temp.asset('PTT.BK'), 'buy', 1000, 35.50, 39.76, '2026-12-02 10:00+07');

-- Case 2, US stock: deposit 5,000 USD (fx 34.00) → buy 10 AAPL @ 300.00, fee 1.00.
insert into public.transactions (portfolio_id, asset_id, type, quantity, fx_rate_to_thb, traded_at) values
  (:p_us, pg_temp.asset('CASH-USD'), 'deposit', 5000, 34.00, '2026-12-01 09:00+07');
insert into public.transactions (portfolio_id, asset_id, type, quantity, price, fee, fx_rate_to_thb, traded_at) values
  (:p_us, pg_temp.asset('AAPL'), 'buy', 10, 300.00, 1.00, 34.00, '2026-12-02 22:00+07');

-- Case 3, gold: deposit 100,000 → buy 2 baht-gold at 40,000 THB per baht-gold.
-- 1 baht-gold = 15.244 g × 0.965 / 31.1035 g = 0.4729519186 oz, so the app stores
-- quantity 0.9459038372 oz at 84,575.1934337879 THB/oz (cost 80,000.00).
insert into public.transactions (portfolio_id, asset_id, type, quantity, traded_at) values
  (:p_gold, pg_temp.asset('CASH-THB'), 'deposit', 100000, '2026-12-01 09:00+07');
insert into public.transactions (portfolio_id, asset_id, type, quantity, price, traded_at) values
  (:p_gold, pg_temp.asset('GC=F'), 'buy', 0.9459038372, 84575.1934337879, '2026-12-03 11:00+07');

-- Cash flow: deposit 10,000 → buy 200 PTT @ 36 (fee 10) → sell 50 @ 38 (fee 5) → dividend 120 (fee 0).
insert into public.transactions (portfolio_id, asset_id, type, quantity, price, fee, amount, traded_at) values
  (:p_cash, pg_temp.asset('CASH-THB'), 'deposit', 10000, 0, 0, 0, '2026-12-01 09:00+07'),
  (:p_cash, pg_temp.asset('PTT.BK'), 'buy', 200, 36, 10, 0, '2026-12-02 10:00+07'),
  (:p_cash, pg_temp.asset('PTT.BK'), 'sell', 50, 38, 5, 0, '2026-12-03 10:00+07'),
  (:p_cash, pg_temp.asset('PTT.BK'), 'dividend', 0, 0, 0, 120, '2026-12-04 10:00+07'),
  (:p_cash, pg_temp.asset('CASH-THB'), 'fee', 25, 0, 0, 0, '2026-12-05 10:00+07');

-- ── validation trigger + constraints ───────────────────────────────────────
select throws_ok(
  format($$ insert into public.transactions (portfolio_id, asset_id, type, quantity, traded_at)
            values (%L, %L, 'deposit', 100, now()) $$, :p_th, pg_temp.asset('PTT.BK')),
  '23514', null, 'deposit into a stock is rejected');
select throws_ok(
  format($$ insert into public.transactions (portfolio_id, asset_id, type, quantity, price, traded_at)
            values (%L, %L, 'buy', 100, 1, now()) $$, :p_th, pg_temp.asset('CASH-THB')),
  '23514', null, 'buying cash is rejected');
select throws_ok(
  format($$ insert into public.transactions (portfolio_id, asset_id, type, quantity, price, traded_at)
            values (%L, %L, 'buy', 0, 10, now()) $$, :p_th, pg_temp.asset('PTT.BK')),
  '23514', null, 'buy with zero quantity is rejected');
select throws_ok(
  format($$ insert into public.transactions (portfolio_id, asset_id, type, quantity, price, traded_at)
            values (%L, %L, 'buy', -5, 10, now()) $$, :p_th, pg_temp.asset('PTT.BK')),
  '23514', null, 'negative quantity is rejected');
select is(
  (select fx_rate_to_thb from public.transactions where portfolio_id = :p_th and type = 'buy'),
  1.00000000::numeric, 'THB assets always carry fx 1');

-- ── acceptance: THB value matches the hand calculation ─────────────────────
-- Case 1: PTT 1,000 × 37.80 = 37,800.00; cash 50,000 − 35,539.76 = 14,460.24.
select is((select round(market_value_thb, 2) from public.v_holdings_valued
           where portfolio_id = :p_th and provider_symbol = 'PTT.BK'), 37800.00, 'case 1: PTT valued at the latest close');
select is((select round(market_value_thb, 2) from public.v_holdings_valued
           where portfolio_id = :p_th and provider_symbol = 'CASH-THB'), 14460.24, 'case 1: buy and fee leave the cash');
select is((select round(sum(market_value_thb), 2) from public.v_holdings_valued where portfolio_id = :p_th),
          52260.24, 'case 1: portfolio value 52,260.24 THB');
select is((select price_date from public.v_holdings_valued
           where portfolio_id = :p_th and provider_symbol = 'PTT.BK'), '2026-12-11'::date, 'case 1: price date reported');

-- Case 2: AAPL 10 × 338.65 × 33.90 = 114,802.35; cash (5,000 − 3,001) × 33.90 = 67,766.10.
select is((select round(market_value_thb, 2) from public.v_holdings_valued
           where portfolio_id = :p_us and provider_symbol = 'AAPL'), 114802.35, 'case 2: AAPL in THB at the latest FX');
select is((select round(quantity, 2) from public.v_holdings_valued
           where portfolio_id = :p_us and provider_symbol = 'CASH-USD'), 1999.00, 'case 2: USD cash after buy and fee');
select is((select round(sum(market_value_thb), 2) from public.v_holdings_valued where portfolio_id = :p_us),
          182568.45, 'case 2: portfolio value 182,568.45 THB');

-- Case 3: 0.9459038372 oz × 127,240.26 = 120,357.05; cash 100,000 − 80,000.00 = 20,000.00.
select is((select round(market_value_thb, 2) from public.v_holdings_valued
           where portfolio_id = :p_gold and provider_symbol = 'GC=F'), 120357.05, 'case 3: 2 baht-gold valued in THB');
select is((select round(sum(market_value_thb), 2) from public.v_holdings_valued where portfolio_id = :p_gold),
          140357.05, 'case 3: portfolio value 140,357.05 THB');
select is((select round(sum(weight), 6) from public.v_holdings_valued where portfolio_id = :p_gold),
          1.000000, 'weights sum to 1');

-- Cash flow: 10,000 − 7,210 + 1,895 + 120 − 25 = 4,780; PTT 150 left.
select is((select quantity from public.v_holdings_valued
           where portfolio_id = :p_cash and provider_symbol = 'CASH-THB'), 4780::numeric, 'buy, sell, dividend and fee move cash');
select is((select quantity from public.v_holdings_valued
           where portfolio_id = :p_cash and provider_symbol = 'PTT.BK'), 150::numeric, 'sell reduces the position');

-- ── snapshots ──────────────────────────────────────────────────────────────
select ok(public.refresh_portfolio_snapshots(:p_th) > 0, 'A refreshes snapshots of own portfolio');
select is((select total_value_thb from public.portfolio_snapshots where portfolio_id = :p_th and date = '2026-12-01'),
          50000.0000, 'snapshot before the buy is the deposit');
-- 12-02 has no close yet: PTT falls back to the trade price 35.50 → 35,500 + 14,460.24.
select is((select total_value_thb from public.portfolio_snapshots where portfolio_id = :p_th and date = '2026-12-02'),
          49960.2400, 'snapshot before the first close uses the trade price');
select is((select total_value_thb from public.portfolio_snapshots where portfolio_id = :p_th and date = '2026-12-12'),
          52260.2400, 'snapshot carries the last close forward');
select is((select (by_class ->> 'th_equity')::numeric from public.portfolio_snapshots
           where portfolio_id = :p_th and date = '2026-12-11'), 37800.00, 'snapshot splits value by asset class');

-- ── user B ─────────────────────────────────────────────────────────────────
reset role;
select pg_temp.login_as(:user_b);

select is((select count(*)::int from public.transactions), 0, 'B sees none of A''s transactions');
select is((select count(*)::int from public.v_holdings_valued), 0, 'B sees none of A''s holdings');
select is((select count(*)::int from public.portfolio_snapshots), 0, 'B sees none of A''s snapshots');
select throws_ok(
  format($$ insert into public.transactions (portfolio_id, asset_id, type, quantity, traded_at)
            values (%L, %L, 'deposit', 1, now()) $$, :p_th, pg_temp.asset('CASH-THB')),
  '42501', null, 'B cannot add a transaction to A''s portfolio');
select throws_ok(format('select public.refresh_portfolio_snapshots(%L)', :p_th), '42501', null,
  'B cannot refresh A''s snapshots');

update public.transactions set quantity = 1;
delete from public.transactions;

reset role;
select is((select count(*)::int from public.transactions where portfolio_id in (:p_th, :p_us, :p_gold, :p_cash)), 11, 'B''s update and delete touched nothing');

select * from finish();
rollback;
