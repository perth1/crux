import "server-only";

import { cache } from "react";

import { getCurrentUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

import { OptimizeParams, OptimizeView } from "./schema";

export interface Scenario {
  id: string;
  name: string;
  createdAt: string;
  dataAsOf: string;
  /** null when the stored row no longer matches the current schema. */
  view: OptimizeView | null;
}

/** Saved optimizer runs of a portfolio, newest first (RLS limits them to the owner). */
export const getScenarios = cache(async (portfolioId: string): Promise<Scenario[]> => {
  await getCurrentUser();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("analysis_runs")
    .select("id, name, created_at, data_as_of, params, result")
    .eq("portfolio_id", portfolioId)
    .eq("type", "optimize")
    .order("created_at", { ascending: false })
    .limit(50);
  if (error) throw new Error(`getScenarios: ${error.message}`);
  return data.map((r) => {
    const params = OptimizeParams.safeParse(r.params);
    const view = params.success
      ? OptimizeView.safeParse({ ...(r.result as object), params: params.data })
      : null;
    return { id: r.id, name: r.name, createdAt: r.created_at, dataAsOf: r.data_as_of, view: view?.success ? view.data : null };
  });
});
