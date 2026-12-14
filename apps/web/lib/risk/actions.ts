"use server";

import { getCurrentUser } from "@/lib/auth";
import { PortfolioId } from "@/lib/portfolios/schema";

import { computeMonteCarlo, computeRisk } from "./compute";
import { MonteCarloParams, RiskParams, type ActionResult, type MonteCarloView, type RiskView } from "./schema";

const INVALID = "Check the settings";

/** Risk metrics of the portfolio as it stands now; only the settings come from the client. */
export async function runRisk(portfolioId: string, input: unknown): Promise<ActionResult<RiskView>> {
  await getCurrentUser();
  if (!PortfolioId.safeParse(portfolioId).success) return { status: "error", message: INVALID };
  const params = RiskParams.safeParse(input);
  if (!params.success) return { status: "error", message: params.error.issues[0]?.message ?? INVALID };
  return computeRisk(portfolioId, params.data);
}

export async function runMonteCarlo(portfolioId: string, input: unknown): Promise<ActionResult<MonteCarloView>> {
  await getCurrentUser();
  if (!PortfolioId.safeParse(portfolioId).success) return { status: "error", message: INVALID };
  const params = MonteCarloParams.safeParse(input);
  if (!params.success) return { status: "error", message: params.error.issues[0]?.message ?? INVALID };
  return computeMonteCarlo(portfolioId, params.data);
}
