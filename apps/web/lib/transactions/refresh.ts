import "server-only";

import { revalidatePath } from "next/cache";

import type { createClient } from "@/lib/supabase/server";

type Supabase = Pick<Awaited<ReturnType<typeof createClient>>, "rpc">;

export const SNAPSHOT_STALE_WARNING =
  "The value chart and automatic dividends haven't caught up with this change yet. They will update with your next transaction or overnight.";

/**
 * After a ledger write: rebuild automatic dividends and daily values from `fromDate`.
 *
 * The write is already committed, so a failed refresh is recorded on the portfolio
 * (snapshots_stale_from); the next refresh of that portfolio or the nightly job starts from there.
 * Returns the warning to show the user, if any.
 */
export async function refreshAfterWrite(
  supabase: Supabase,
  portfolioId: string,
  fromDate: string,
): Promise<string | undefined> {
  const { error } = await supabase.rpc("refresh_portfolio_snapshots", { p_portfolio_id: portfolioId, p_from: fromDate });
  revalidatePath(`/p/${portfolioId}`, "layout");
  revalidatePath("/dashboard");
  if (!error) return undefined;
  console.error("refresh_portfolio_snapshots failed", portfolioId, fromDate, error.message);
  const mark = await supabase.rpc("mark_snapshots_stale", { p_portfolio_id: portfolioId, p_from: fromDate });
  if (mark.error) console.error("mark_snapshots_stale failed", portfolioId, mark.error.message);
  return SNAPSHOT_STALE_WARNING;
}
