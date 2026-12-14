-- Phase 7: conversations belong to their owner; quotas count per user and cannot be lifted by a client.
begin;
create extension if not exists pgtap with schema extensions;

select plan(22);

\set user_a '''aaaaaaaa-0000-4000-8000-0000000000a7'''
\set user_b '''bbbbbbbb-0000-4000-8000-0000000000b7'''
\set p_a '''aaaaaaaa-1111-4000-8000-0000000000a7'''
\set p_b '''bbbbbbbb-1111-4000-8000-0000000000b7'''
\set c_a '''aaaaaaaa-2222-4000-8000-0000000000a7'''

insert into auth.users (id, email) values (:user_a, 'a7@example.test'), (:user_b, 'b7@example.test');
insert into public.portfolios (id, user_id, name) values (:p_a, :user_a, 'Main'), (:p_b, :user_b, 'Other');

create function pg_temp.login_as(uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  set local role authenticated;
$$;

select ok((select relrowsecurity from pg_class where oid = 'public.ai_conversations'::regclass), 'RLS on ai_conversations');
select ok((select relrowsecurity from pg_class where oid = 'public.ai_messages'::regclass), 'RLS on ai_messages');
select ok((select relrowsecurity from pg_class where oid = 'public.usage_counters'::regclass), 'RLS on usage_counters');
select ok(not has_function_privilege('anon', 'public.use_quota(text, boolean)', 'execute'), 'anon cannot use quota');

-- Conversations and messages
select pg_temp.login_as(:user_a);
select lives_ok(
  format($$ insert into public.ai_conversations (portfolio_id, title) values (%L, 'ความเสี่ยง') $$, :p_a),
  'owner starts a conversation on their portfolio'
);
select is((select user_id from public.ai_conversations), :user_a::uuid, 'user_id defaults to the caller');
select throws_ok(
  format($$ insert into public.ai_conversations (portfolio_id, title) values (%L, 'x') $$, :p_b),
  '42501', null, 'cannot attach a conversation to someone else''s portfolio'
);
select throws_ok(
  format($$ insert into public.ai_conversations (user_id, title) values (%L, 'x') $$, :user_b),
  '42501', null, 'cannot set user_id'
);
reset role;
update public.ai_conversations set id = :c_a;
select pg_temp.login_as(:user_a);

select lives_ok(
  format($$ insert into public.ai_messages (conversation_id, role, content, tokens_in, tokens_out)
            values (%L, 'user', '{"text": "Sharpe คืออะไร"}', null, null) $$, :c_a),
  'owner appends a message'
);
select ok(
  (select updated_at >= created_at from public.ai_conversations where id = :c_a),
  'a message touches the conversation'
);
select throws_ok(
  format($$ insert into public.ai_messages (conversation_id, role, content)
            values (%L, 'system', '{}') $$, :c_a),
  '23514', null, 'unknown role rejected'
);
select throws_ok(
  format($$ insert into public.ai_messages (conversation_id, role, content)
            values (%L, 'user', jsonb_build_object('text', repeat('x', 100000))) $$, :c_a),
  '23514', null, 'oversized message rejected'
);
select throws_ok($$ update public.ai_messages set content = '{}' $$, '42501', null, 'messages are append-only');

select pg_temp.login_as(:user_b);
select is((select count(*)::int from public.ai_conversations), 0, 'other user sees no conversation');
select is((select count(*)::int from public.ai_messages), 0, 'other user sees no message');
select throws_ok(
  format($$ insert into public.ai_messages (conversation_id, role, content) values (%L, 'user', '{}') $$, :c_a),
  '42501', null, 'other user cannot write into the conversation'
);

-- Quotas
select pg_temp.login_as(:user_a);
select throws_ok(
  $$ insert into public.usage_counters (user_id, bucket, window_start, count) values (auth.uid(), 'assistant', now(), 0) $$,
  '42501', null, 'counters are not writable directly'
);
select is(
  (select array[used, quota] from public.use_quota('assistant', false)),
  array[0, 30], 'report without consuming'
);
create function pg_temp.use_many(n int) returns boolean[] language plpgsql as $$
declare
  v boolean[] := '{}';
  ok boolean;
begin
  for i in 1..n loop
    select allowed into ok from public.use_quota('assistant');
    v := v || ok;
  end loop;
  return v;
end;
$$;
select is(pg_temp.use_many(31), array_fill(true, array[30]) || false, '30 assistant messages a day, the 31st refused');
select is((select count from public.usage_counters where bucket = 'assistant'), 30, 'a refused use is not counted');
select throws_ok($$ select * from public.use_quota('admin') $$, '22023', null, 'unknown bucket rejected');

select pg_temp.login_as(:user_b);
select is((select used from public.use_quota('assistant')), 1, 'each user has their own quota');

reset role;
select * from finish();
rollback;
