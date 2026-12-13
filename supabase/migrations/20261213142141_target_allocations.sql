-- Phase 3: target allocation per portfolio (PLAN.md §2.3, §5.2).
-- A target is set either for an asset class or for one asset (asset-level targets are optional and
-- not used by the app yet). Weights of a portfolio's class targets always sum to exactly 1; the app
-- writes them only through set_target_allocations(), which replaces the whole set atomically.

create table public.target_allocations (
  id uuid primary key default gen_random_uuid(),
  portfolio_id uuid not null references public.portfolios (id) on delete cascade,
  asset_class public.asset_class,
  asset_id uuid references public.assets (id),
  target_weight numeric(6, 5) not null check (target_weight between 0 and 1),
  min_weight numeric(6, 5) check (min_weight between 0 and 1),
  max_weight numeric(6, 5) check (max_weight between 0 and 1),
  created_at timestamptz not null default now(),
  check ((asset_class is null) <> (asset_id is null)),
  check (min_weight is null or max_weight is null or min_weight <= max_weight)
);

create unique index target_allocations_class_key
  on public.target_allocations (portfolio_id, asset_class) where asset_class is not null;
create unique index target_allocations_asset_key
  on public.target_allocations (portfolio_id, asset_id) where asset_id is not null;

alter table public.target_allocations enable row level security;

create policy "targets: read own" on public.target_allocations
  for select to authenticated
  using (exists (
    select 1 from public.portfolios p
    where p.id = portfolio_id and p.user_id = (select auth.uid())
  ));
create policy "targets: insert own" on public.target_allocations
  for insert to authenticated
  with check (exists (
    select 1 from public.portfolios p
    where p.id = portfolio_id and p.user_id = (select auth.uid())
  ));
create policy "targets: update own" on public.target_allocations
  for update to authenticated
  using (exists (
    select 1 from public.portfolios p
    where p.id = portfolio_id and p.user_id = (select auth.uid())
  ))
  with check (exists (
    select 1 from public.portfolios p
    where p.id = portfolio_id and p.user_id = (select auth.uid())
  ));
create policy "targets: delete own" on public.target_allocations
  for delete to authenticated
  using (exists (
    select 1 from public.portfolios p
    where p.id = portfolio_id and p.user_id = (select auth.uid())
  ));

revoke all on public.target_allocations from anon, authenticated;
grant select, insert, delete on public.target_allocations to authenticated;
grant update (target_weight, min_weight, max_weight) on public.target_allocations to authenticated;

/*
 * Replaces a portfolio's class-level targets and its rebalance band in one transaction.
 * p_targets: [{"asset_class": "th_equity", "weight": 0.3}, ...] — weights in [0, 1], at most four
 * decimals (0.01 percentage points), summing to exactly 1; classes left out (or 0) have no target.
 * An empty array clears the targets. Runs as the caller (security invoker), so RLS decides whether
 * the portfolio is theirs: someone else's portfolio is "not found".
 */
create function public.set_target_allocations(p_portfolio_id uuid, p_targets jsonb, p_band numeric)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  total numeric := 0;
  item jsonb;
  w numeric;
begin
  if jsonb_typeof(p_targets) is distinct from 'array' then
    raise exception 'targets must be a JSON array' using errcode = '22023';
  end if;

  for item in select * from jsonb_array_elements(p_targets) loop
    w := (item ->> 'weight')::numeric;
    if w is null or w < 0 or w > 1 or w <> round(w, 4) then
      raise exception 'invalid weight %', item ->> 'weight' using errcode = '22023';
    end if;
    total := total + w;
  end loop;

  if jsonb_array_length(p_targets) > 0 and total <> 1 then
    raise exception 'weights must sum to 1 (got %)', total using errcode = '22023';
  end if;

  update public.portfolios set rebalance_band = p_band where id = p_portfolio_id;
  if not found then
    raise exception 'portfolio not found' using errcode = 'P0002';
  end if;

  delete from public.target_allocations where portfolio_id = p_portfolio_id and asset_class is not null;

  insert into public.target_allocations (portfolio_id, asset_class, target_weight)
  select p_portfolio_id, (e ->> 'asset_class')::public.asset_class, (e ->> 'weight')::numeric
  from jsonb_array_elements(p_targets) as e
  where (e ->> 'weight')::numeric > 0;
end;
$$;

revoke execute on function public.set_target_allocations(uuid, jsonb, numeric) from public, anon;
grant execute on function public.set_target_allocations(uuid, jsonb, numeric) to authenticated;
