-- Let users choose which asset class an asset counts toward in allocation (e.g. GLD → gold,
-- BND → bond), without touching the global catalog. assets.asset_class keeps driving pricing,
-- currency and units; the override only regroups holdings for allocation, drift and rebalance.

-- Bonds exist only through overrides (bond ETFs); no catalog asset is natively a bond.
alter type public.asset_class add value if not exists 'bond' after 'us_equity';

create table public.asset_class_overrides (
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  asset_id uuid not null references public.assets (id) on delete cascade,
  asset_class public.asset_class not null,
  created_at timestamptz not null default now(),
  primary key (user_id, asset_id)
);

-- Cash balances are the ledger's own and always count as cash.
create function private.asset_class_override_check()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (select a.asset_class from public.assets a where a.id = new.asset_id) = 'cash' then
    raise exception 'cash balances cannot be regrouped' using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger asset_class_overrides_check
  before insert or update on public.asset_class_overrides
  for each row execute function private.asset_class_override_check();

alter table public.asset_class_overrides enable row level security;

create policy "class overrides: read own" on public.asset_class_overrides
  for select to authenticated using (user_id = (select auth.uid()));
create policy "class overrides: insert own" on public.asset_class_overrides
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy "class overrides: update own" on public.asset_class_overrides
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
create policy "class overrides: delete own" on public.asset_class_overrides
  for delete to authenticated using (user_id = (select auth.uid()));

revoke all on public.asset_class_overrides from anon, authenticated;
grant select, insert, delete on public.asset_class_overrides to authenticated;
grant update (asset_class) on public.asset_class_overrides to authenticated;
