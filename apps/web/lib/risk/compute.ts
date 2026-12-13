import "server-only";

import { z } from "zod";

import { buildUniverse } from "@/lib/optimize/request";
import { quantErrorMessage } from "@/lib/optimize/schema";
import { getPortfolioSummary } from "@/lib/portfolio/data";
import { getPortfolio } from "@/lib/portfolios/data";
import { getProfile } from "@/lib/profile/data";
import { quantFetch } from "@/lib/quant-client";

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

const GENERIC = "คำนวณไม่สำเร็จ กรุณาลองใหม่อีกครั้ง";
const NOTHING_HELD = "ยังไม่มีสินทรัพย์ที่มีราคาให้คำนวณ";

type Quant<T> = { ok: true; data: T } | { ok: false; message: string };

async function callQuant<T>(path: string, body: unknown, schema: z.ZodType<T>): Promise<Quant<T>> {
  let res: Response;
  try {
    res = await quantFetch(path, { method: "POST", body: JSON.stringify(body) });
  } catch (err) {
    console.error(`${path}: quant unreachable`, err);
    return { ok: false, message: "บริการคำนวณไม่ตอบสนอง กรุณาลองใหม่อีกครั้ง" };
  }
  const json: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    const code = z.object({ error: z.object({ code: z.string() }) }).safeParse(json).data?.error.code;
    if (!code || code === "VALIDATION_ERROR") console.error(`${path}: quant rejected`, res.status, json);
    return { ok: false, message: quantErrorMessage(code) };
  }
  const parsed = schema.safeParse(json);
  if (!parsed.success) {
    console.error(`${path}: unexpected quant response`, parsed.error.issues.slice(0, 3));
    return { ok: false, message: GENERIC };
  }
  return { ok: true, data: parsed.data };
}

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
