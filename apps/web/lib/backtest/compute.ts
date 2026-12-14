import "server-only";

import Decimal from "decimal.js";

import { getTargets } from "@/lib/allocation/data";
import { hasTargets } from "@/lib/allocation/rebalance";
import { buildUniverse } from "@/lib/optimize/request";
import { getPortfolioSummary } from "@/lib/portfolio/data";
import { getPortfolio } from "@/lib/portfolios/data";
import { getProfile } from "@/lib/profile/data";
import { callQuant } from "@/lib/quant-client/call";

import { currentWeights, splitTargets, toBacktestRequest } from "./request";
import { QuantBacktestOut, type BacktestParams, type BacktestResult } from "./schema";

/** What the page needs to set up the form: the portfolio as held and the user's targets. */
export async function loadBacktestSetup(portfolioId: string) {
  const portfolio = await getPortfolio(portfolioId);
  const [summary, targets, profile] = await Promise.all([
    getPortfolioSummary(portfolio.id),
    getTargets(portfolio.id),
    getProfile(),
  ]);
  const universe = buildUniverse(summary.holdings);
  return { portfolio, universe, targets, riskFreeRate: profile.riskFreeRate };
}

export type BacktestSetup = Awaited<ReturnType<typeof loadBacktestSetup>>;

/** Default settings: the user's targets when set, the portfolio value as capital, its own band. */
export function defaultParams(setup: BacktestSetup): BacktestParams {
  const usable = hasTargets(setup.targets.weights) && splitTargets(setup.universe.assets, setup.targets.weights);
  const capital = new Decimal(setup.universe.totalValueThb);
  return {
    weightSource: usable ? "target" : "current",
    frequency: "weekly",
    lookbackYears: 5,
    initialCapital: capital.gt(0) ? capital.toFixed(2) : "1000000.00",
    costPercent: "0.15",
    buyAndHold: true,
    calendars: ["quarterly", "yearly"],
    threshold: true,
    band: new Decimal(setup.targets.band || "0.05").mul(100).toDecimalPlaces(2).toString(),
  };
}

export async function computeBacktest(setup: BacktestSetup, params: BacktestParams): Promise<BacktestResult> {
  const { universe, targets, riskFreeRate } = setup;
  let weights = currentWeights(universe.assets);
  let dropped: string[] = [];
  if (params.weightSource === "target") {
    const split = splitTargets(universe.assets, targets.weights);
    if (!split) return { status: "error", message: "ยังไม่ได้ตั้งสัดส่วนเป้าหมาย หรือไม่มีสินทรัพย์ในกลุ่มที่ตั้งไว้" };
    weights = split.weights;
    dropped = split.dropped;
  }
  if (!Object.values(weights).some((w) => w > 0) || !universe.assets.some((a) => a.id !== "cash" && (weights[a.id] ?? 0) > 0)) {
    return { status: "error", message: "ต้องมีสินทรัพย์ที่มีความเสี่ยงอย่างน้อย 1 รายการในสัดส่วนที่ใช้" };
  }

  const body = toBacktestRequest(universe.assets, weights, params, riskFreeRate);
  const quant = await callQuant("/v1/backtest", body, QuantBacktestOut);
  if (!quant.ok) return { status: "error", message: quant.message };
  return {
    status: "success",
    view: {
      params,
      riskFreeRate,
      assets: universe.assets
        .filter((a) => (weights[a.id] ?? 0) > 0)
        .map((a) => ({ ...a, targetWeight: weights[a.id]! })),
      droppedClasses: dropped,
      quant: quant.data,
    },
  };
}
