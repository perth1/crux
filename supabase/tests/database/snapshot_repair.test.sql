-- A failed snapshot refresh is recorded (mark_snapshots_stale) and repaired by the next refresh of
-- the portfolio or by the nightly job, from the earliest stale date.
begin;
create extension if not exists pgtap with schema extensions;

select plan(11);

\set user_a '''aaaaaaaa-0000-4000-8000-0000000000e1'''
\set user_b '''bbbbbbbb-0000-4000-8000-0000000000e1'''
\set p      '''22222222-0000-4000-8000-0000000000e1'''

insert into auth.users (id, email) values (:user_a, 'stale-a@example.test'), (:user_b, 'stale-b@example.test');
insert into public.portfolios (id, user_id, name) values (:p, :user_a, 'Stale');

create function pg_temp.asset(sym text) returns uuid language sql stable as $$
  select id from public.assets where provider_symbol = sym
$$;
create function pg_temp.login_as(uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  set local role authenticated;
$$;
create function pg_temp.stale() returns date language sql stable security definer as $$
  select snapshots_stale_from from public.portfolios where id = '22222222-0000-4000-8000-0000000000e1'
$$;
create function pg_temp.value_on(d date) returns numeric language sql stable security definer as $$
  select total_value_thb from public.portfolio_snapshots
  where portfolio_id = '22222222-0000-4000-8000-0000000000e1' and date = d
$$;

-- ── privileges ──────────────────────────────────────────────────────────────
select ok(has_function_privilege('authenticated', 'public.mark_snapshots_stale(uuid, date)', 'EXECUTE'),
  'users can mark their portfolio stale');
select ok(not has_function_privilege('anon', 'public.mark_snapshots_stale(uuid, date)', 'EXECUTE'),
  'anon cannot');
select ok(not has_column_privilege('authenticated', 'public.portfolios', 'snapshots_stale_from', 'UPDATE'),
  'users cannot write the stale date directly');

-- ── a deposit whose refresh "failed": no snapshots for its date yet ─────────
select pg_temp.login_as(:user_a);
insert into public.transactions (portfolio_id, asset_id, type, quantity, price, fx_rate_to_thb, traded_at) values
  (:p, pg_temp.asset('CASH-THB'), 'deposit', 1000, 1, 1, '2025-01-06 12:00+07');
select public.mark_snapshots_stale(:p, '2025-03-01');
select public.mark_snapshots_stale(:p, '2025-01-06');
select public.mark_snapshots_stale(:p, '2025-06-01');
select is(pg_temp.stale(), '2025-01-06'::date, 'the earliest stale date is kept');
select is(pg_temp.value_on('2025-01-06'), null, 'no snapshot yet for the stale range');

-- ── another user cannot mark it ─────────────────────────────────────────────
select pg_temp.login_as(:user_b);
select throws_ok(format('select public.mark_snapshots_stale(%L, %L)', :p, '2020-01-01'), '42501', null,
  'another user cannot mark someone else''s portfolio');

-- ── the next write refreshes from today, but the stale range is covered ────
select pg_temp.login_as(:user_a);
select public.refresh_portfolio_snapshots(:p, current_date);
select is(pg_temp.value_on('2025-01-06'), 1000::numeric, 'the next refresh rebuilds the stale range');
select is(pg_temp.stale(), null, 'and clears the stale date');

-- ── the nightly job repairs it too ──────────────────────────────────────────
select public.mark_snapshots_stale(:p, '2025-01-06');
reset role;
delete from public.portfolio_snapshots where portfolio_id = :p and date < current_date - 30;
select ok(public.refresh_snapshots_since(current_date - 10) > 0, 'nightly refresh runs'); -- as the job would (security definer)
select is(pg_temp.value_on('2025-01-06'), 1000::numeric, 'nightly refresh rebuilds a stale range older than its window');
select is(pg_temp.stale(), null, 'and clears the stale date');

select * from finish();
rollback;
