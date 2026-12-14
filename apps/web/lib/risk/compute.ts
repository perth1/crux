import "server-only";

import { buildUniverse } from "@/lib/optimize/request";
import { getPortfolioSummary } from "@/lib/portfolio/data";
import { getPortfolio } from "@/lib/portfolios/data";
import { getProfile } from "@/lib/profile/data";
import { callQuant } from "@/lib/quant-client/call";

import { hasWeight, toMonteCarloRequest, toRiskRequest } from "./request";
import {
  QuantMonteCarloOut,
  QuantRiskOut,
  type ActionResult,
  type MonteCarloParams,
  type MonteCarloView,
  type RiskParams,
  type RiskView,
} from "./schema";

const NOTHING_HELD = "ยังไม่มีสินทรัพย์ที่มีราคาให้คำนวณ";

/** The portfolio as held now, rebuilt on the server from the owner's holdings (RLS). */
async function load(portfolioId: string) {
  const portfolio = await getPortfolio(portfolioId);
  const [summary, profile] = await Promise.all([getPortfolioSummary(portfolio.id), getProfile()]);
  return { universe: buildUniverse(summary.holdings), riskFreeRate: profile.riskFreeRate };
}

export async function computeRisk(portfolioId: string, params: RiskParams): Promise<ActionResult<RiskView>> {
  const { universe, riskFreeRate } = await load(portfolioId);
  if (!hasWeight(universe.assets)) return { status: "error", message: NOTHING_HELD };
  const quant = await callQuant("/v1/risk", toRiskRequest(universe.assets, params, riskFreeRate), QuantRiskOut);
  if (!quant.ok) return { status: "error", message: quant.message };
  return {
    status: "success",
    view: { params, riskFreeRate, totalValueThb: universe.totalValueThb, assets: universe.assets, quant: quant.data },
  };
}

export async function computeMonteCarlo(
  portfolioId: string,
  params: MonteCarloParams,
): Promise<ActionResult<MonteCarloView>> {
  const { universe, riskFreeRate } = await load(portfolioId);
  if (!hasWeight(universe.assets)) return { status: "error", message: NOTHING_HELD };
  const body = toMonteCarloRequest(universe.assets, universe.totalValueThb, params, riskFreeRate);
  const quant = await callQuant("/v1/montecarlo", body, QuantMonteCarloOut);
  if (!quant.ok) return { status: "error", message: quant.message };
  return { status: "success", view: { params, riskFreeRate, assets: universe.assets, quant: quant.data } };
}
