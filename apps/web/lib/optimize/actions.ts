"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { getCurrentUser } from "@/lib/auth";
import { getPortfolioSummary } from "@/lib/portfolio/data";
import { getPortfolio } from "@/lib/portfolios/data";
import { PortfolioId } from "@/lib/portfolios/schema";
import { getProfile } from "@/lib/profile/data";
import { callQuant } from "@/lib/quant-client/call";
import { createClient } from "@/lib/supabase/server";

import { buildUniverse, toQuantRequest } from "./request";
import {
  OptimizeParams,
  OptimizeView,
  QuantOptimizeOut,
  ScenarioName,
  type RunResult,
} from "./schema";

const GENERIC = "Couldn't run the calculation. Please try again.";

/**
 * Runs the optimizer on the portfolio as it stands now. The asset list and current weights are
 * rebuilt on the server from the user's own holdings; only the settings come from the client.
 */
export async function runOptimizer(portfolioId: string, input: unknown): Promise<RunResult> {
  await getCurrentUser();
  if (!PortfolioId.safeParse(portfolioId).success) return { status: "error", message: GENERIC };
  const params = OptimizeParams.safeParse(input);
  if (!params.success) return { status: "error", message: params.error.issues[0]?.message ?? GENERIC };

  const portfolio = await getPortfolio(portfolioId);
  const [summary, profile] = await Promise.all([getPortfolioSummary(portfolio.id), getProfile()]);
  const { assets } = buildUniverse(summary.holdings);
  const body = toQuantRequest(assets, params.data, profile.riskFreeRate);
  if (body.assets.length === 0) {
    return { status: "error", message: "No priced assets to optimize yet" };
  }

  const quant = await callQuant("/v1/optimize", body, QuantOptimizeOut);
  if (!quant.ok) return { status: "error", message: quant.message };
  return {
    status: "success",
    view: { params: params.data, riskFreeRate: profile.riskFreeRate, assets: assets.filter((a) => body.assets.some((b) => b.asset_id === a.id)), quant: quant.data },
  };
}

export type ScenarioResult = { status: "success"; id: string } | { status: "error"; message: string };

/** Saves a result the user is looking at, so it can be reopened as it was (PLAN.md §4.4). */
export async function saveScenario(portfolioId: string, name: string, view: unknown): Promise<ScenarioResult> {
  await getCurrentUser();
  if (!PortfolioId.safeParse(portfolioId).success) return { status: "error", message: "Couldn't save" };
  const parsedName = ScenarioName.safeParse(name);
  if (!parsedName.success) return { status: "error", message: parsedName.error.issues[0]!.message };
  const parsed = OptimizeView.safeParse(view);
  if (!parsed.success) return { status: "error", message: "Couldn't save: the result is invalid" };

  const { params, ...result } = parsed.data;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("analysis_runs")
    .insert({
      portfolio_id: portfolioId,
      type: "optimize",
      name: parsedName.data,
      params,
      result,
      data_as_of: result.quant.data_as_of,
    })
    .select("id")
    .single();
  if (error) {
    const full = error.code === "23514" && error.message.includes("at most 50");
    return { status: "error", message: full ? "Up to 50 scenarios per portfolio. Delete an old one first." : "Couldn't save. Please try again." };
  }
  revalidatePath(`/p/${portfolioId}/optimize`);
  return { status: "success", id: data.id };
}

export async function deleteScenario(portfolioId: string, id: string): Promise<ScenarioResult> {
  await getCurrentUser();
  if (!PortfolioId.safeParse(portfolioId).success || !z.uuid().safeParse(id).success) {
    return { status: "error", message: "Couldn't delete" };
  }
  const supabase = await createClient();
  const { error, count } = await supabase
    .from("analysis_runs")
    .delete({ count: "exact" })
    .eq("id", id)
    .eq("portfolio_id", portfolioId);
  if (error || count === 0) return { status: "error", message: "Couldn't delete. Please try again." };
  revalidatePath(`/p/${portfolioId}/optimize`);
  return { status: "success", id };
}
