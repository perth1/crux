-- Phase 4: saved scenarios of the quant tools (PLAN.md §4.4, §5.2). Optimizer first; backtest,
-- Monte Carlo and risk reuse the table in later phases.

create type public.analysis_type as enum ('optimize', 'backtest', 'montecarlo', 'risk');

create table public.analysis_runs (
  id uuid primary key default gen_random_uuid(),
  portfolio_id uuid not null references public.portfolios (id) on delete cascade,
  type public.analysis_type not null,
  name text not null check (char_length(btrim(name)) between 1 and 80),
  params jsonb not null check (jsonb_typeof(params) = 'object'),
  -- A result is a few KB (weights, 50 frontier points); the cap keeps a client from storing blobs.
  result jsonb not null check (jsonb_typeof(result) = 'object' and pg_column_size(result) <= 65536),
  data_as_of date not null,
  created_at timestamptz not null default now()
);

create index analysis_runs_portfolio_idx on public.analysis_runs (portfolio_id, type, created_at desc);

-- At most 50 saved runs per portfolio and tool.
create function private.analysis_runs_limit()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (select count(*) from public.analysis_runs
      where portfolio_id = new.portfolio_id and type = new.type) >= 50 then
    raise exception 'at most 50 saved runs per portfolio and tool' using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger analysis_runs_limit
  before insert on public.analysis_runs
  for each row execute function private.analysis_runs_limit();

alter table public.analysis_runs enable row level security;

create policy "analysis runs: read own" on public.analysis_runs
  for select to authenticated
  using (exists (
    select 1 from public.portfolios p
    where p.id = portfolio_id and p.user_id = (select auth.uid())
  ));
create policy "analysis runs: insert own" on public.analysis_runs
  for insert to authenticated
  with check (exists (
    select 1 from public.portfolios p
    where p.id = portfolio_id and p.user_id = (select auth.uid())
  ));
create policy "analysis runs: rename own" on public.analysis_runs
  for update to authenticated
  using (exists (
    select 1 from public.portfolios p
    where p.id = portfolio_id and p.user_id = (select auth.uid())
  ))
  with check (exists (
    select 1 from public.portfolios p
    where p.id = portfolio_id and p.user_id = (select auth.uid())
  ));
create policy "analysis runs: delete own" on public.analysis_runs
  for delete to authenticated
  using (exists (
    select 1 from public.portfolios p
    where p.id = portfolio_id and p.user_id = (select auth.uid())
  ));

revoke all on public.analysis_runs from anon, authenticated;
grant select, insert, delete on public.analysis_runs to authenticated;
grant update (name) on public.analysis_runs to authenticated;
