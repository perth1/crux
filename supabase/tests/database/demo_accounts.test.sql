-- Demo accounts: the sample portfolio is built from stored closes, belongs to the caller only, is
-- built once, cannot be marked demo by users; expired anonymous users are purged with their data;
-- anonymous users get 5 assistant messages a day.
begin;
create extension if not exists pgtap with schema extensions;

select plan(17);

\set anon_a '''aaaaaaaa-0000-4000-8000-0000000000f1'''
\set anon_old '''aaaaaaaa-0000-4000-8000-0000000000f2'''
\set user_old '''aaaaaaaa-0000-4000-8000-0000000000f3'''

insert into auth.users (id, is_anonymous, created_at) values
  (:anon_a, true, now()),
  (:anon_old, true, now() - interval '8 days');
insert into auth.users (id, email, created_at) values (:user_old, 'old@example.test', now() - interval '30 days');
insert into public.portfolios (user_id, name) values (:anon_old, 'Old demo'), (:user_old, 'Kept');

create function pg_temp.asset(sym text) returns uuid language sql stable as $$
  select id from public.assets where provider_symbol = sym
$$;
create function pg_temp.login_as(uid uuid, anonymous boolean) returns void language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', uid, 'role', 'authenticated', 'is_anonymous', anonymous)::text, true);
  set local role authenticated;
$$;
create function pg_temp.held(p uuid, sym text) returns numeric language sql stable as $$
  select quantity from public.v_holdings where portfolio_id = p and asset_id = pg_temp.asset(sym)
$$;

-- Fixture market data: flat prices every day for the last three years and a bit (rolled back).
delete from public.prices_daily where asset_id in (select id from public.assets where provider_symbol in
  ('PTT.BK', 'CPALL.BK', 'ADVANC.BK', 'KBANK.BK', 'GC=F', 'VOO', 'AAPL', 'MSFT', 'BTC-USD'));
delete from public.fx_daily where pair = 'USDTHB';
delete from public.dividends;
delete from public.splits;
insert into public.fx_daily (pair, date, rate)
select 'USDTHB', d::date, 34 from generate_series(current_date - interval '1100 days', current_date, interval '1 day') d;
insert into public.prices_daily (asset_id, date, close, adj_close)
select pg_temp.asset(p.sym), d::date, p.close, p.close
from (values ('PTT.BK', 35::numeric), ('CPALL.BK', 60), ('ADVANC.BK', 200), ('KBANK.BK', 130),
             ('GC=F', 70000), ('VOO', 400), ('AAPL', 200), ('MSFT', 400), ('BTC-USD', 50000)) p(sym, close)
cross join generate_series(current_date - interval '1100 days', current_date, interval '1 day') d;

-- ── privileges ──────────────────────────────────────────────────────────────
select ok(not has_function_privilege('anon', 'public.create_demo_portfolio()', 'EXECUTE'), 'anon cannot build a demo');
select ok(not has_function_privilege('authenticated', 'public.purge_expired_demo_users(interval)', 'EXECUTE'),
  'users cannot purge');
select ok(has_function_privilege('crux_ingest', 'public.purge_expired_demo_users(interval)', 'EXECUTE'),
  'the ingest job purges');
select ok(not has_column_privilege('authenticated', 'public.portfolios', 'is_demo', 'UPDATE'),
  'users cannot mark a portfolio as demo');

-- ── an anonymous visitor builds the sample ──────────────────────────────────
select pg_temp.login_as(:anon_a, true);
create temp table demo as select public.create_demo_portfolio() as id;
grant select on demo to authenticated;

select ok((select is_demo from public.portfolios where id = (select id from demo)), 'the portfolio is marked demo');
select is(public.create_demo_portfolio(), (select id from demo), 'a second call returns the same portfolio');
select is((select count(*)::int from public.portfolios), 1, 'the visitor sees only their own portfolio');

-- PTT: floor(120,000 / 35 / 100) × 100 = 3,400, half sold eighteen months later.
select is(pg_temp.held((select id from demo), 'PTT.BK'), 1700::numeric, 'Thai stocks in 100-share lots, half of PTT sold');
-- VOO: floor(3,500 / 400) = 8, then floor(2,800 / 400) = 7.
select is(pg_temp.held((select id from demo), 'VOO'), 15::numeric, 'whole US shares, topped up later');
select is(pg_temp.held((select id from demo), 'BTC-USD'), 0.03000::numeric, 'crypto to 5 decimals');
-- 9,000 − 3,200 − 2,000 − 1,200 − 1,500 + 3,000 − 2,800
select is(pg_temp.held((select id from demo), 'CASH-USD'), 1300::numeric, 'USD cash never goes negative');
select ok(pg_temp.held((select id from demo), 'CASH-THB') > 0, 'THB cash left over');
select is((select sum(target_weight) from public.target_allocations where portfolio_id = (select id from demo)),
  1.00000::numeric, 'targets add up to 100%');
select ok((select count(*) from public.portfolio_snapshots where portfolio_id = (select id from demo)) > 1000,
  'daily snapshots for the whole history');
select is((select quota from public.use_quota('assistant', false)), 5, 'anonymous users get 5 assistant messages a day');

-- ── nightly purge ───────────────────────────────────────────────────────────
reset role; -- as the function owner would run it for crux_ingest (privilege checked above)
select is(public.purge_expired_demo_users(), 1, 'one anonymous user is past seven days');
select is(
  (select array_agg(name order by name) from public.portfolios where user_id in (:anon_a, :anon_old, :user_old)),
  array['Kept', 'Sample portfolio'], 'their portfolio went with them; recent and real users stay');

select * from finish();
rollback;
