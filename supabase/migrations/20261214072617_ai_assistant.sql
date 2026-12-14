-- Phase 7: AI Assistant conversations and per-user rate limits (PLAN.md §5.2, §7, §10).

create table public.ai_conversations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  portfolio_id uuid references public.portfolios (id) on delete set null,
  title text not null check (char_length(btrim(title)) between 1 and 80),
  created_at timestamptz not null default now(),
  -- Last message time, kept by a trigger so the list can be sorted by recent activity.
  updated_at timestamptz not null default now()
);

create index ai_conversations_user_idx on public.ai_conversations (user_id, portfolio_id, updated_at desc);

create table public.ai_messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.ai_conversations (id) on delete cascade,
  role text not null check (role in ('user', 'assistant', 'tool')),
  -- A message is text plus the tools it used; the cap keeps a client from storing blobs.
  content jsonb not null check (jsonb_typeof(content) = 'object' and pg_column_size(content) <= 65536),
  tokens_in int check (tokens_in >= 0),
  tokens_out int check (tokens_out >= 0),
  created_at timestamptz not null default now()
);

create index ai_messages_conversation_idx on public.ai_messages (conversation_id, created_at);

create function private.ai_conversation_touch()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.ai_conversations set updated_at = new.created_at where id = new.conversation_id;
  return new;
end;
$$;

create trigger ai_messages_touch
  after insert on public.ai_messages
  for each row execute function private.ai_conversation_touch();

alter table public.ai_conversations enable row level security;
alter table public.ai_messages enable row level security;

create policy "ai conversations: read own" on public.ai_conversations
  for select to authenticated
  using (user_id = (select auth.uid()));
-- A conversation may point only at one of the user's own portfolios.
create policy "ai conversations: insert own" on public.ai_conversations
  for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and (portfolio_id is null or exists (
      select 1 from public.portfolios p where p.id = portfolio_id and p.user_id = (select auth.uid())
    ))
  );
create policy "ai conversations: delete own" on public.ai_conversations
  for delete to authenticated
  using (user_id = (select auth.uid()));

create policy "ai messages: read own" on public.ai_messages
  for select to authenticated
  using (exists (
    select 1 from public.ai_conversations c
    where c.id = conversation_id and c.user_id = (select auth.uid())
  ));
create policy "ai messages: insert own" on public.ai_messages
  for insert to authenticated
  with check (exists (
    select 1 from public.ai_conversations c
    where c.id = conversation_id and c.user_id = (select auth.uid())
  ));

revoke all on public.ai_conversations from anon, authenticated;
revoke all on public.ai_messages from anon, authenticated;
grant select, delete on public.ai_conversations to authenticated;
grant insert (portfolio_id, title) on public.ai_conversations to authenticated;
-- Messages are an append-only log: no update, deleted with their conversation.
grant select on public.ai_messages to authenticated;
grant insert (conversation_id, role, content, tokens_in, tokens_out) on public.ai_messages to authenticated;

-- Rate limits (§10). Users read their own counters; only use_quota() writes them, and the limits
-- live here so a client cannot pick its own.
create table public.usage_counters (
  user_id uuid not null references public.profiles (id) on delete cascade,
  bucket text not null check (bucket in ('assistant', 'quant')),
  -- Start of the window: midnight Bangkok time (assistant) or the top of the hour (quant).
  window_start timestamptz not null,
  count int not null default 0 check (count >= 0),
  primary key (user_id, bucket, window_start)
);

alter table public.usage_counters enable row level security;

create policy "usage counters: read own" on public.usage_counters
  for select to authenticated
  using (user_id = (select auth.uid()));

revoke all on public.usage_counters from anon, authenticated;
grant select on public.usage_counters to authenticated;

/*
 * Counts one use of a bucket for the calling user when p_consume, or only reports when not.
 * A use over the limit is refused and not counted. Assistant: 30 messages per Bangkok day;
 * quant: 60 requests per hour.
 */
create function public.use_quota(p_bucket text, p_consume boolean default true)
returns table (allowed boolean, used int, quota int, resets_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_quota int;
  v_start timestamptz;
  v_reset timestamptz;
  v_used int;
begin
  if v_uid is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  case p_bucket
    when 'assistant' then
      v_quota := 30;
      v_start := date_trunc('day', now() at time zone 'Asia/Bangkok') at time zone 'Asia/Bangkok';
      v_reset := v_start + interval '1 day';
    when 'quant' then
      v_quota := 60;
      v_start := date_trunc('hour', now());
      v_reset := v_start + interval '1 hour';
    else
      raise exception 'unknown bucket %', p_bucket using errcode = '22023';
  end case;

  if not p_consume then
    select c.count into v_used from public.usage_counters c
    where c.user_id = v_uid and c.bucket = p_bucket and c.window_start = v_start;
    v_used := coalesce(v_used, 0);
    return query select v_used < v_quota, v_used, v_quota, v_reset;
    return;
  end if;

  -- Old windows are of no use; drop the caller's own as we go.
  delete from public.usage_counters c
  where c.user_id = v_uid and c.bucket = p_bucket and c.window_start < v_start - interval '2 days';

  insert into public.usage_counters as c (user_id, bucket, window_start, count)
  values (v_uid, p_bucket, v_start, 1)
  on conflict (user_id, bucket, window_start)
    do update set count = c.count + 1 where c.count < v_quota
  returning c.count into v_used;

  if v_used is null then
    -- The row exists and is at the limit: the update was skipped.
    return query select false, v_quota, v_quota, v_reset;
  else
    return query select true, v_used, v_quota, v_reset;
  end if;
end;
$$;

revoke all on function public.use_quota(text, boolean) from public, anon;
grant execute on function public.use_quota(text, boolean) to authenticated;
