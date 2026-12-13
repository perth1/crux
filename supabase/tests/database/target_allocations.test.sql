-- Phase 3: target allocations are private to the portfolio owner and always sum to 100%.
begin;
create extension if not exists pgtap with schema extensions;

select plan(16);

\set user_a '''aaaaaaaa-0000-4000-8000-0000000000a3'''
\set user_b '''bbbbbbbb-0000-4000-8000-0000000000b3'''
\set p_a '''aaaaaaaa-1111-4000-8000-0000000000a3'''

insert into auth.users (id, email) values (:user_a, 'a3@example.test'), (:user_b, 'b3@example.test');
insert into public.portfolios (id, user_id, name) values (:p_a, :user_a, 'Main');

create function pg_temp.login_as(uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  set local role authenticated;
$$;

select ok((select relrowsecurity from pg_class where oid = 'public.target_allocations'::regclass), 'RLS on target_allocations');
select ok(not has_table_privilege('anon', 'public.target_allocations', 'SELECT'), 'anon cannot read targets');

-- ── owner ──────────────────────────────────────────────────────────────────
select pg_temp.login_as(:user_a);

select lives_ok(
  format($$ select public.set_target_allocations(%L, '[
    {"asset_class": "th_equity", "weight": 0.3}, {"asset_class": "us_equity", "weight": 0.3},
    {"asset_class": "gold", "weight": 0.15}, {"asset_class": "crypto", "weight": 0.05},
    {"asset_class": "cash", "weight": 0.2}]', 0.05) $$, :p_a),
  'owner sets five class targets'
);
select is((select count(*)::int from public.target_allocations where portfolio_id = :p_a), 5, 'five rows stored');
select is((select sum(target_weight) from public.target_allocations where portfolio_id = :p_a), 1.00000::numeric, 'weights sum to 1');

select lives_ok(
  format($$ select public.set_target_allocations(%L, '[
    {"asset_class": "th_equity", "weight": 0.6025}, {"asset_class": "cash", "weight": 0.3975},
    {"asset_class": "gold", "weight": 0}]', 0.03) $$, :p_a),
  'replacing the set (0.01 pp precision, a zero weight)'
);
select is((select count(*)::int from public.target_allocations where portfolio_id = :p_a), 2, 'old rows replaced; zero weight not stored');
select is((select rebalance_band from public.portfolios where id = :p_a), 0.0300::numeric, 'band updated with the targets');

select throws_ok(
  format($$ select public.set_target_allocations(%L, '[{"asset_class": "th_equity", "weight": 0.5}, {"asset_class": "cash", "weight": 0.49}]', 0.05) $$, :p_a),
  '22023', null, 'weights not summing to 1 are rejected'
);
select throws_ok(
  format($$ select public.set_target_allocations(%L, '[{"asset_class": "th_equity", "weight": 0.33333}, {"asset_class": "cash", "weight": 0.66667}]', 0.05) $$, :p_a),
  '22023', null, 'more than 4 decimals is rejected'
);
select throws_ok(
  format($$ select public.set_target_allocations(%L, '[{"asset_class": "th_equity", "weight": 1.2}, {"asset_class": "cash", "weight": -0.2}]', 0.05) $$, :p_a),
  '22023', null, 'weights outside [0, 1] are rejected'
);
select throws_ok(
  format($$ select public.set_target_allocations(%L, '[{"asset_class": "cash", "weight": 1}]', 0.9) $$, :p_a),
  '23514', null, 'band outside 0.5%%–50%% is rejected'
);
select is((select count(*)::int from public.target_allocations where portfolio_id = :p_a), 2, 'a rejected call leaves the targets unchanged');

-- ── another user ───────────────────────────────────────────────────────────
reset role;
select pg_temp.login_as(:user_b);

select is((select count(*)::int from public.target_allocations), 0, 'B sees none of A''s targets');
select throws_ok(
  format($$ select public.set_target_allocations(%L, '[{"asset_class": "cash", "weight": 1}]', 0.05) $$, :p_a),
  'P0002', null, 'B cannot set targets on A''s portfolio'
);
select throws_ok(
  format($$ insert into public.target_allocations (portfolio_id, asset_class, target_weight) values (%L, 'cash', 1) $$, :p_a),
  '42501', null, 'B cannot insert into A''s portfolio'
);

select * from finish();
rollback;
