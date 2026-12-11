-- Phase 1 acceptance (PLAN.md §12): user A can never see or change user B's data.
-- Runs on a throwaway local database: `supabase test db` (CI job `db`).
begin;
create extension if not exists pgtap with schema extensions;

select plan(27);

-- ── fixtures (as postgres) ─────────────────────────────────────────────────
\set user_a '''aaaaaaaa-0000-4000-8000-000000000001'''
\set user_b '''bbbbbbbb-0000-4000-8000-000000000002'''

insert into auth.users (id, email, raw_user_meta_data)
values
  (:user_a, 'a@example.test', '{"full_name": "  Alice  "}'),
  (:user_b, 'b@example.test', '{}');

-- Impersonate a signed-in user the same way PostgREST does.
create function pg_temp.login_as(uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  set local role authenticated;
$$;

-- ── schema guarantees ──────────────────────────────────────────────────────
select ok((select relrowsecurity from pg_class where oid = 'public.profiles'::regclass), 'RLS on profiles');
select ok((select relrowsecurity from pg_class where oid = 'public.portfolios'::regclass), 'RLS on portfolios');
select ok(not has_table_privilege('authenticated', 'public.portfolios', 'TRUNCATE'), 'no TRUNCATE (bypasses RLS)');

-- ── trigger: profile auto-create ───────────────────────────────────────────
select is((select count(*)::int from public.profiles where id in (:user_a, :user_b)), 2, 'sign-up creates a profile per user');
select is((select display_name from public.profiles where id = :user_a), 'Alice', 'display_name taken from OAuth metadata, trimmed');
select is((select display_name from public.profiles where id = :user_b), null, 'display_name null when metadata is empty');

-- ── user A ─────────────────────────────────────────────────────────────────
select pg_temp.login_as(:user_a);

select lives_ok($$ insert into public.portfolios (name) values ('Retirement') $$, 'A creates a portfolio (user_id defaults to auth.uid())');
select throws_ok($$ insert into public.portfolios (name) values ('Retirement') $$, '23505', null, 'duplicate name for the same user is rejected');
select throws_ok($$ insert into public.portfolios (name) values ('  ') $$, '23514', null, 'blank name is rejected');
select is((select count(*)::int from public.portfolios), 1, 'A sees exactly their own portfolio');
select is((select count(*)::int from public.profiles), 1, 'A sees only their own profile');

select lives_ok($$ update public.profiles set display_name = 'A' where id = auth.uid() $$, 'A edits own display_name');
select throws_ok($$ update public.profiles set risk_free_rate = 0.5 where id = auth.uid() $$, '23514', null, 'risk_free_rate capped at 20%');
select throws_ok($$ update public.profiles set id = gen_random_uuid() where id = auth.uid() $$, '42501', null, 'profile id is not updatable');
select throws_ok(
  $$ update public.portfolios set user_id = 'bbbbbbbb-0000-4000-8000-000000000002' $$,
  '42501', null, 'portfolio cannot be handed to another user'
);

-- ── user B ─────────────────────────────────────────────────────────────────
reset role;
select pg_temp.login_as(:user_b);

select is((select count(*)::int from public.portfolios), 0, 'B sees none of A''s portfolios');
select is((select count(*)::int from public.profiles where id = :user_a), 0, 'B cannot read A''s profile');

update public.portfolios set name = 'hijacked';
delete from public.portfolios;
update public.profiles set display_name = 'hijacked' where id = :user_a;

select throws_ok(
  $$ insert into public.portfolios (user_id, name) values ('aaaaaaaa-0000-4000-8000-000000000001', 'Planted') $$,
  '42501', null, 'B cannot create a portfolio owned by A'
);
select lives_ok($$ insert into public.portfolios (name) values ('Retirement') $$, 'the same name is fine for a different user');
select is((select count(*)::int from public.portfolios), 1, 'B sees only their own portfolio');

-- ── anon ───────────────────────────────────────────────────────────────────
reset role;
select set_config('request.jwt.claims', '{"role": "anon"}', true);
set local role anon;
select throws_ok($$ select * from public.portfolios $$, '42501', null, 'anon has no access to portfolios');
select throws_ok($$ select * from public.profiles $$, '42501', null, 'anon has no access to profiles');

-- ── verify as postgres that B's writes changed nothing of A's ──────────────
reset role;
select is((select name from public.portfolios where user_id = :user_a), 'Retirement', 'B''s update did not touch A''s portfolio');
select is((select count(*)::int from public.portfolios where user_id = :user_a), 1, 'B''s delete did not remove A''s portfolio');
select is((select display_name from public.profiles where id = :user_a), 'A', 'B''s update did not touch A''s profile');

-- ── account deletion cascades (PDPA, §2.1) ─────────────────────────────────
delete from auth.users where id = :user_a;
select is(
  (select count(*)::int from public.profiles where id = :user_a)
    + (select count(*)::int from public.portfolios where user_id = :user_a),
  0, 'deleting the auth user removes their profile and portfolios'
);
select is((select count(*)::int from public.portfolios where user_id = :user_b), 1, 'other users are unaffected');

select * from finish();
rollback;
