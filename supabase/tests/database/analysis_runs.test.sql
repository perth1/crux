-- Phase 4: saved scenarios belong to the portfolio owner only.
begin;
create extension if not exists pgtap with schema extensions;

select plan(9);

\set user_a '''aaaaaaaa-0000-4000-8000-0000000000a5'''
\set user_b '''bbbbbbbb-0000-4000-8000-0000000000b5'''
\set p_a '''aaaaaaaa-1111-4000-8000-0000000000a5'''

insert into auth.users (id, email) values (:user_a, 'a5@example.test'), (:user_b, 'b5@example.test');
insert into public.portfolios (id, user_id, name) values (:p_a, :user_a, 'Main');

create function pg_temp.login_as(uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  set local role authenticated;
$$;

select ok((select relrowsecurity from pg_class where oid = 'public.analysis_runs'::regclass), 'RLS on analysis_runs');

select pg_temp.login_as(:user_a);
select lives_ok(
  format($$ insert into public.analysis_runs (portfolio_id, type, name, params, result, data_as_of)
            values (%L, 'optimize', 'Max Sharpe', '{"objective": "max_sharpe"}', '{"weights": {}}', '2026-12-11') $$, :p_a),
  'owner saves a scenario'
);
select throws_ok(
  format($$ insert into public.analysis_runs (portfolio_id, type, name, params, result, data_as_of)
            values (%L, 'optimize', '  ', '{}', '{}', '2026-12-11') $$, :p_a),
  '23514', null, 'blank name rejected'
);
select throws_ok(
  format($$ insert into public.analysis_runs (portfolio_id, type, name, params, result, data_as_of)
            values (%L, 'optimize', 'big', '{}', jsonb_build_object('x', repeat('x', 100000)), '2026-12-11') $$, :p_a),
  '23514', null, 'oversized result rejected'
);
select lives_ok($$ update public.analysis_runs set name = 'Renamed' $$, 'owner renames');
select throws_ok($$ update public.analysis_runs set result = '{}' $$, '42501', null, 'result is immutable');

reset role;
select pg_temp.login_as(:user_b);
select is((select count(*)::int from public.analysis_runs), 0, 'B sees none of A''s runs');
select throws_ok(
  format($$ insert into public.analysis_runs (portfolio_id, type, name, params, result, data_as_of)
            values (%L, 'optimize', 'x', '{}', '{}', '2026-12-11') $$, :p_a),
  '42501', null, 'B cannot save into A''s portfolio'
);
delete from public.analysis_runs;
reset role;
select is((select count(*)::int from public.analysis_runs where portfolio_id = :p_a), 1, 'B cannot delete A''s runs');

select * from finish();
rollback;
