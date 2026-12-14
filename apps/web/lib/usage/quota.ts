import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "@/lib/supabase/database.types";

/** Per-user rate limits (PLAN.md §10), counted in the database by `use_quota()`. */
export type QuotaBucket = "assistant" | "quant";

export interface Quota {
  allowed: boolean;
  used: number;
  quota: number;
  /** ISO time the window resets. */
  resetsAt: string;
}

/**
 * Counts one use when `consume` (refused and not counted once the limit is reached), or only
 * reports. Null when the counter cannot be reached, so callers decide whether to fail open.
 */
export async function checkQuota(
  supabase: SupabaseClient<Database>,
  bucket: QuotaBucket,
  consume = true,
): Promise<Quota | null> {
  const { data, error } = await supabase.rpc("use_quota", { p_bucket: bucket, p_consume: consume });
  const row = data?.[0];
  if (error || !row) {
    console.error(`checkQuota(${bucket}): ${error?.message ?? "no row"}`);
    return null;
  }
  return { allowed: row.allowed, used: row.used, quota: row.quota, resetsAt: row.resets_at };
}

/** "14:00 (Bangkok time)". */
export function bangkokTime(iso: string): string {
  const t = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Bangkok",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(iso));
  return `${t} (Bangkok time)`;
}

export function quotaMessage(bucket: QuotaBucket, q: Quota): string {
  return bucket === "assistant"
    ? `You have used all ${q.quota} AI assistant messages for today. You can ask again after midnight (Bangkok time).`
    : `You have used all ${q.quota} calculations for this hour. You can run more at ${bangkokTime(q.resetsAt)}.`;
}
