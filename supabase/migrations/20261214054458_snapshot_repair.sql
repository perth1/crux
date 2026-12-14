-- Repair a snapshot refresh that failed after a ledger write.
--
-- refresh_portfolio_snapshots runs right after a transaction is saved or deleted. It rebuilds the
-- automatic dividends and the daily values from the trade date. If it fails (statement timeout on a
-- long history, a dropped connection), the write itself is already committed, and the nightly job
-- only recomputes the last 10 days: an edit to an old trade would leave the chart and the automatic
-- dividends wrong for good. The app now records how far back a portfolio is stale; the next
-- successful refresh of that portfolio (the next write, or the nightly job) starts from there.

alter table public.portfolios add column snapshots_stale_from date;

comment on column public.portfolios.snapshots_stale_from is
  'Earliest date whose snapshots and automatic dividends may be out of date after a failed refresh; '
  'cleared by the next successful refresh. Not writable by users (no column grant).';

-- Called by the app (as the owner) when a refresh failed. Keeps the earliest date.
create function public.mark_snapshots_stale(p_portfolio_id uuid, p_from date)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.portfolios p
     set snapshots_stale_from = least(p.snapshots_stale_from, p_from)
   where p.id = p_portfolio_id and p.user_id = (select auth.uid());
  if not found then
    raise exception 'portfolio not found' using errcode = '42501';
  end if;
end;
$$;

revoke execute on function public.mark_snapshots_stale(uuid, date) from public, anon;
grant execute on function public.mark_snapshots_stale(uuid, date) to authenticated;

-- Same as before, but also covers a stale range and clears it on success.
create or replace function public.refresh_portfolio_snapshots(p_portfolio_id uuid, p_from date default null)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_changed date;
  v_stale date;
  v_from date;
  v_count integer;
begin
  select p.snapshots_stale_from into v_stale
    from public.portfolios p
   where p.id = p_portfolio_id and p.user_id = (select auth.uid());
  if not found then
    raise exception 'portfolio not found' using errcode = '42501';
  end if;
  v_changed := private.sync_auto_dividends(p_portfolio_id);
  -- null p_from = everything; least() ignores the nulls among the rest
  v_from := case when p_from is null then null else least(p_from, v_changed, v_stale) end;
  v_count := private.compute_snapshots(p_portfolio_id, v_from);
  if v_stale is not null then
    update public.portfolios set snapshots_stale_from = null where id = p_portfolio_id;
  end if;
  return v_count;
end;
$$;

create or replace function public.refresh_snapshots_since(p_from date)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row record;
  v_changed date;
  v_total integer := 0;
begin
  for v_row in
    select p.id, p.snapshots_stale_from as stale
      from public.portfolios p
     where exists (select 1 from public.transactions t where t.portfolio_id = p.id)
  loop
    v_changed := private.sync_auto_dividends(v_row.id);
    v_total := v_total + private.compute_snapshots(v_row.id, least(p_from, v_changed, v_row.stale));
    if v_row.stale is not null then
      update public.portfolios set snapshots_stale_from = null where id = v_row.id;
    end if;
  end loop;
  return v_total;
end;
$$;
