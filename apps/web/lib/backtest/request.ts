import Decimal from "decimal.js";

import type { TargetWeights } from "@/lib/allocation/rebalance";
import type { AssetClass } from "@/lib/assets/meta";
import type { OptimizeAsset } from "@/lib/optimize/schema";

import type { BacktestParams } from "./schema";

export interface TargetSplit {
  /** Asset id → target weight (ratios summing to 1). */
  weights: Record<string, number>;
  /** Classes with a target but no priced holding in them; their share went to the others. */
  dropped: AssetClass[];
}

/**
 * Asset-level target weights from the user's class targets: each class target is split across the
 * assets held in that class in proportion to their current value (as the rebalance calculator
 * does), cash goes to the merged cash line. Classes nobody holds are dropped and the rest scaled up
 * to 100%. Null when there is no usable target.
 */
export function splitTargets(assets: OptimizeAsset[], targets: TargetWeights): TargetSplit | null {
  const raw: Record<string, Decimal> = {};
  const dropped: AssetClass[] = [];
  for (const [cls, w] of Object.entries(targets) as [AssetClass, string | undefined][]) {
    const target = new Decimal(w ?? 0);
    if (target.lte(0)) continue;
    const members = assets.filter((a) => a.assetClass === cls && a.currentWeight > 0);
    const held = members.reduce((s, a) => s.add(a.currentWeight), new Decimal(0));
    if (held.lte(0)) {
      dropped.push(cls);
      continue;
    }
    for (const a of members) raw[a.id] = target.mul(a.currentWeight).div(held);
  }
  const total = Object.values(raw).reduce((s, w) => s.add(w), new Decimal(0));
  if (total.lte(0)) return null;
  return {
    weights: Object.fromEntries(
      Object.entries(raw).map(([id, w]) => [id, w.div(total).toDecimalPlaces(8).toNumber()]),
    ),
    dropped,
  };
}

/** The current holdings as weights (what is held now, positive values only). */
export const currentWeights = (assets: OptimizeAsset[]): Record<string, number> =>
  Object.fromEntries(assets.filter((a) => a.currentWeight > 0).map((a) => [a.id, a.currentWeight]));

export interface QuantPolicyIn {
  kind: "none" | "calendar" | "threshold";
  frequency?: BacktestParams["calendars"][number];
  band?: number;
}

export interface QuantBacktestIn {
  assets: { asset_id: string; asset_class: AssetClass }[];
  weights: Record<string, number>;
  lookback_years: BacktestParams["lookbackYears"];
  risk_free_rate: number;
  frequency: BacktestParams["frequency"];
  initial_capital: number;
  cost_bps: number;
  policies: QuantPolicyIn[];
}

/** Policies in a fixed order: buy & hold, monthly, quarterly, yearly, threshold. */
export function toPolicies(params: BacktestParams): QuantPolicyIn[] {
  const out: QuantPolicyIn[] = [];
  if (params.buyAndHold) out.push({ kind: "none" });
  for (const f of ["monthly", "quarterly", "yearly"] as const) {
    if (params.calendars.includes(f)) out.push({ kind: "calendar", frequency: f });
  }
  if (params.threshold) out.push({ kind: "threshold", band: new Decimal(params.band).div(100).toNumber() });
  return out;
}

/** The /v1/backtest body. Only assets with a target weight are sent. */
export function toBacktestRequest(
  assets: OptimizeAsset[],
  weights: Record<string, number>,
  params: BacktestParams,
  riskFreeRate: number,
): QuantBacktestIn {
  const used = assets.filter((a) => (weights[a.id] ?? 0) > 0);
  return {
    assets: used.map((a) => ({ asset_id: a.id, asset_class: a.assetClass })),
    weights: Object.fromEntries(used.map((a) => [a.id, weights[a.id]!])),
    lookback_years: params.lookbackYears,
    risk_free_rate: riskFreeRate,
    frequency: params.frequency,
    initial_capital: new Decimal(params.initialCapital).toDecimalPlaces(2).toNumber(),
    cost_bps: new Decimal(params.costPercent).mul(100).toNumber(),
    policies: toPolicies(params),
  };
}
