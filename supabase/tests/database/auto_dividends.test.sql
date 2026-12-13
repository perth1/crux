-- Automatic dividends: entitlement by shares held the day before the ex-date, withholding tax
-- (SET 10%, US 15%), the rows are rebuilt when trades change, and users cannot write them.
begin;
create extension if not exists pgtap with schema extensions;

select plan(22);

\set user_a '''aaaaaaaa-0000-4000-8000-0000000000d1'''
\set p      '''22222222-0000-4000-8000-0000000000d1'''

insert into auth.users (id, email) values (:user_a, 'div@example.test');
insert into public.portfolios (id, user_id, name) values (:p, :user_a, 'Dividends');

create function pg_temp.asset(sym text) returns uuid language sql stable as $$
  select id from public.assets where provider_symbol = sym
$$;
create function pg_temp.login_as(uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  set local role authenticated;
$$;
create function pg_temp.auto(sym text, ex date) returns public.transactions language sql stable as $$
  select t.* from public.transactions t
  where t.is_auto and t.asset_id = pg_temp.asset(sym)
    and t.portfolio_id = '22222222-0000-4000-8000-0000000000d1' -- = :p; psql variables are not expanded inside function bodies
    and (t.traded_at at time zone 'Asia/Bangkok')::date = ex
$$;

-- Fixture market data only (a local stack may hold ingested history; all rolled back).
delete from public.dividends;
delete from public.fx_daily where pair = 'USDTHB';
insert into public.fx_daily (pair, date, rate) values ('USDTHB', '2026-09-01', 34.00), ('USDTHB', '2026-11-07', 33.50);
insert into public.dividends (asset_id, ex_date, amount) values
  (pg_temp.asset('PTT.BK'), '2026-10-07', 1.40),
  (pg_temp.asset('PTT.BK'), '2026-11-20', 0.50),
  (pg_temp.asset('AAPL'), '2026-11-10', 0.26),
  (pg_temp.asset('PTT.BK'), current_date + 30, 9.99); -- announced, not yet ex: ignored

-- ── privileges ──────────────────────────────────────────────────────────────
select ok(not has_function_privilege('authenticated', 'private.sync_auto_dividends(uuid)', 'EXECUTE'),
  'users cannot call the dividend sync directly');
select ok(not has_table_privilege('authenticated', 'public.dividends', 'INSERT'), 'users cannot write dividends');
select ok(has_table_privilege('crux_ingest', 'public.dividends', 'INSERT'), 'ingest role writes dividends');

-- ── user A trades ───────────────────────────────────────────────────────────
select pg_temp.login_as(:user_a);
insert into public.transactions (portfolio_id, asset_id, type, quantity, price, fx_rate_to_thb, traded_at) values
  (:p, pg_temp.asset('CASH-THB'), 'deposit', 100000, 1, 1, '2026-09-01 12:00+07'),
  (:p, pg_temp.asset('PTT.BK'), 'buy', 1000, 35, 1, '2026-09-02 12:00+07'),
  (:p, pg_temp.asset('PTT.BK'), 'buy', 500, 35, 1, '2026-10-07 12:00+07'), -- bought on the ex-date
  (:p, pg_temp.asset('PTT.BK'), 'sell', 300, 36, 1, '2026-11-01 12:00+07'),
  (:p, pg_temp.asset('CASH-USD'), 'deposit', 5000, 1, 34, '2026-09-01 12:00+07'),
  (:p, pg_temp.asset('AAPL'), 'buy', 10, 250, 34, '2026-09-03 12:00+07');
select public.refresh_portfolio_snapshots(:p);

select is((select count(*)::int from public.transactions where portfolio_id = :p and is_auto), 3,
  'one auto dividend per past ex-date with shares held');
-- PTT 7 Oct: the 500 bought on the ex-date do not count → 1,000 × 1.40 = 1,400.00 − 10% = 1,260.00
select is((pg_temp.auto('PTT.BK', '2026-10-07')).quantity, 1000::numeric, 'shares held the day before the ex-date');
select is((pg_temp.auto('PTT.BK', '2026-10-07')).amount, 1260.00::numeric, 'SET dividend after 10% withholding');
select is((pg_temp.auto('PTT.BK', '2026-10-07')).price, 1.40::numeric, 'price holds the gross dividend per share');
-- PTT 20 Nov: 1,500 − 300 = 1,200 × 0.50 = 600.00 − 60.00 = 540.00
select is((pg_temp.auto('PTT.BK', '2026-11-20')).amount, 540.00::numeric, 'entitlement follows later buys and sells');
-- AAPL 10 Nov: 10 × 0.26 = 2.60 − 15% (0.39) = 2.21 USD at the FX of 7 Nov
select is((pg_temp.auto('AAPL', '2026-11-10')).amount, 2.21::numeric, 'US dividend after 15% withholding');
select is((pg_temp.auto('AAPL', '2026-11-10')).fx_rate_to_thb, 33.50::numeric, 'US dividend at the FX on or before the ex-date');

-- Cash: 100,000 − 35,000 − 17,500 + 10,800 + 1,260 + 540 = 60,100
select is(
  (select quantity from public.v_holdings where portfolio_id = :p and asset_id = pg_temp.asset('CASH-THB')),
  60100::numeric, 'auto dividends land in cash');
select is(
  (select quantity from public.v_holdings where portfolio_id = :p and asset_id = pg_temp.asset('CASH-USD')),
  2502.21::numeric, 'USD dividend lands in USD cash');

-- ── users cannot write auto rows ────────────────────────────────────────────
update public.transactions set amount = 1 where portfolio_id = :p and is_auto;
delete from public.transactions where portfolio_id = :p and is_auto;
select throws_ok(
  format($$ insert into public.transactions (portfolio_id, asset_id, type, amount, traded_at, is_auto)
            values (%L, %L, 'dividend', 5, now(), true) $$, :p, pg_temp.asset('PTT.BK')),
  '42501', null, 'users cannot insert auto dividends');

reset role;
select is((select count(*)::int from public.transactions where portfolio_id = :p and is_auto), 3,
  'users cannot delete auto dividends');
select is((pg_temp.auto('PTT.BK', '2026-10-07')).amount, 1260.00::numeric, 'users cannot change auto dividends');

-- ── changing a trade rebuilds the dividends ─────────────────────────────────
select pg_temp.login_as(:user_a);
update public.transactions set traded_at = '2026-10-01 12:00+07'
where portfolio_id = :p and type = 'sell';
select public.refresh_portfolio_snapshots(:p, '2026-10-01');
-- 7 Oct: 1,000 − 300 = 700 × 1.40 = 980.00 − 98.00 = 882.00; 20 Nov unchanged.
select is((pg_temp.auto('PTT.BK', '2026-10-07')).amount, 882.00::numeric, 'moving a sell earlier lowers the dividend');
select is((pg_temp.auto('PTT.BK', '2026-11-20')).amount, 540.00::numeric, 'later dividends keep their amount');
select is((select count(*)::int from public.transactions where portfolio_id = :p and is_auto), 3,
  'the rebuild leaves no duplicates');

update public.transactions set traded_at = '2026-11-25 12:00+07'
where portfolio_id = :p and type = 'buy' and asset_id = pg_temp.asset('AAPL');
select public.refresh_portfolio_snapshots(:p);
select is((select count(*)::int from public.transactions where portfolio_id = :p and is_auto and asset_id = pg_temp.asset('AAPL')),
  0, 'a buy moved after the ex-date drops the dividend');

-- ── new dividends from the ingest job ───────────────────────────────────────
reset role;
insert into public.dividends (asset_id, ex_date, amount) values (pg_temp.asset('AAPL'), '2026-12-01', 0.26);
select ok(public.refresh_snapshots_since('2026-12-01') > 0, 'the ingest refresh runs (privilege tested in holdings_transactions)');
reset role;
select is((pg_temp.auto('AAPL', '2026-12-01')).amount, 2.21::numeric, 'the ingest refresh adds new dividends');
select ok(
  exists (select 1 from public.portfolio_snapshots where portfolio_id = :p and date = '2026-12-01'),
  'snapshots rebuilt after a new dividend');

select * from finish();
rollback;
