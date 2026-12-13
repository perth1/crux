import "server-only";

import { cache } from "react";

import type { AssetClass } from "@/lib/assets/meta";
import { getCurrentUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

import type { Targets } from "./rebalance";

/** Class-level targets and the rebalance band of one portfolio (RLS limits it to the owner). */
export const getTargets = cache(async (portfolioId: string): Promise<Targets> => {
  await getCurrentUser();
  const supabase = await createClient();
  const [targets, portfolio] = await Promise.all([
    supabase
      .from("target_allocations")
      .select("asset_class, target_weight::text")
      .eq("portfolio_id", portfolioId)
      .not("asset_class", "is", null),
    supabase.from("portfolios").select("rebalance_band::text").eq("id", portfolioId).single(),
  ]);
  if (targets.error) throw new Error(`getTargets: ${targets.error.message}`);
  if (portfolio.error) throw new Error(`getTargets: ${portfolio.error.message}`);

  const weights: Targets["weights"] = {};
  for (const row of targets.data as unknown as { asset_class: AssetClass; target_weight: string }[]) {
    weights[row.asset_class] = row.target_weight;
  }
  return { weights, band: (portfolio.data as unknown as { rebalance_band: string }).rebalance_band };
});
