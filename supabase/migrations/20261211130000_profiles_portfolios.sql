-- Phase 1 — profiles + portfolios with row level security (PLAN.md §5.2, §5.4, §10).
-- Other tables are added by the phase that first needs them.

-- ── profiles ────────────────────────────────────────────────────────────────
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text check (display_name is null or char_length(display_name) <= 60),
  base_currency char(3) not null default 'THB' check (base_currency = 'THB'),
  risk_free_rate numeric(6, 4) not null default 0.0200
    check (risk_free_rate >= 0 and risk_free_rate <= 0.2),
  created_at timestamptz not null default now()
);
comment on table public.profiles is 'One row per auth user; created by trigger, deleted by cascade.';

-- ── portfolios ──────────────────────────────────────────────────────────────
create table public.portfolios (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  name text not null check (name = btrim(name) and char_length(name) between 1 and 60),
  description text check (description is null or char_length(description) <= 280),
  rebalance_band numeric(5, 4) not null default 0.0500
    check (rebalance_band >= 0.005 and rebalance_band <= 0.5),
  is_archived boolean not null default false,
  created_at timestamptz not null default now(),
  unique (user_id, name)
);
create index portfolios_user_id_idx on public.portfolios (user_id);

-- ── profile auto-create on sign-up ──────────────────────────────────────────
create function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, display_name)
  values (
    new.id,
    left(nullif(btrim(coalesce(
      new.raw_user_meta_data ->> 'full_name',
      new.raw_user_meta_data ->> 'name',
      ''
    )), ''), 60)
  );
  return new;
end;
$$;
revoke execute on function public.handle_new_user() from public, anon, authenticated;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ── privileges ──────────────────────────────────────────────────────────────
-- Supabase grants ALL on new public tables to anon/authenticated by default.
-- Tighten it: anon gets nothing; TRUNCATE (which bypasses RLS) is never granted.
revoke all on public.profiles, public.portfolios from anon, authenticated;

grant select on public.profiles to authenticated;
-- Users may edit only these columns; id / created_at / base_currency stay server-owned.
grant update (display_name, risk_free_rate) on public.profiles to authenticated;

grant select, insert, delete on public.portfolios to authenticated;
grant update (name, description, rebalance_band, is_archived) on public.portfolios to authenticated;

-- ── row level security ──────────────────────────────────────────────────────
alter table public.profiles enable row level security;
alter table public.portfolios enable row level security;

create policy "profiles: read own" on public.profiles
  for select to authenticated
  using (id = (select auth.uid()));

create policy "profiles: update own" on public.profiles
  for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

create policy "portfolios: read own" on public.portfolios
  for select to authenticated
  using (user_id = (select auth.uid()));

create policy "portfolios: insert own" on public.portfolios
  for insert to authenticated
  with check (user_id = (select auth.uid()));

create policy "portfolios: update own" on public.portfolios
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create policy "portfolios: delete own" on public.portfolios
  for delete to authenticated
  using (user_id = (select auth.uid()));
