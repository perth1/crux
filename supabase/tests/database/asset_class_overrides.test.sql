-- Users regroup assets for allocation; overrides are private and never apply to cash balances.
begin;
create extension if not exists pgtap with schema extensions;

select plan(10);

\set user_a '''aaaaaaaa-0000-4000-8000-0000000000a4'''
\set user_b '''bbbbbbbb-0000-4000-8000-0000000000b4'''

insert into auth.users (id, email) values (:user_a, 'a4@example.test'), (:user_b, 'b4@example.test');
insert into public.assets (provider_symbol, display_symbol, name, asset_class, currency)
values ('ZZBND', 'ZZBND', 'Test Bond ETF', 'us_equity', 'USD')
on conflict (provider_symbol) do nothing;

create function pg_temp.asset(sym text) returns uuid language sql stable as $$
  select id from public.assets where provider_symbol = sym
$$;
create function pg_temp.login_as(uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  set local role authenticated;
$$;

select ok((select relrowsecurity from pg_class where oid = 'public.asset_class_overrides'::regclass), 'RLS on overrides');
select ok('bond' = any (enum_range(null::public.asset_class)::text[]), 'bond is an asset class');

select pg_temp.login_as(:user_a);
select lives_ok(
  format($$ insert into public.asset_class_overrides (asset_id, asset_class) values (%L, 'bond') $$, pg_temp.asset('ZZBND')),
  'A counts a bond ETF as bonds'
);
select is((select user_id from public.asset_class_overrides), :user_a::uuid, 'user_id defaults to the caller');
select lives_ok(
  format($$ update public.asset_class_overrides set asset_class = 'gold' where asset_id = %L $$, pg_temp.asset('ZZBND')),
  'A changes the group'
);
select throws_ok(
  format($$ insert into public.asset_class_overrides (asset_id, asset_class) values (%L, 'us_equity') $$, pg_temp.asset('CASH-USD')),
  '23514', null, 'cash balances cannot be regrouped'
);
select throws_ok(
  format($$ insert into public.asset_class_overrides (user_id, asset_id, asset_class) values (%L, %L, 'gold') $$,
    :user_b, pg_temp.asset('ZZBND')),
  '42501', null, 'A cannot write an override for B'
);
select is((select asset_class::text from public.assets where provider_symbol = 'ZZBND'), 'us_equity', 'catalog class unchanged');

reset role;
select pg_temp.login_as(:user_b);
select is((select count(*)::int from public.asset_class_overrides), 0, 'B sees none of A''s overrides');
delete from public.asset_class_overrides;
reset role;
select is((select count(*)::int from public.asset_class_overrides where user_id = :user_a), 1, 'B cannot delete A''s override');

select * from finish();
rollback;
