import Decimal from "decimal.js";

import type { AssetClass } from "@/lib/assets/meta";
import type { HoldingView } from "@/lib/portfolio/summary";

import { CASH_KEY, type OptimizeAsset, type OptimizeParams } from "./schema";

/** The quant service accepts at most this many assets (PLAN.md §10), cash included. */
export const MAX_ASSETS = 30;
/** Spreading strength when "diversify" is on: enough to stop single-asset corners, small next to risk. */
export const L2_GAMMA = 0.1;

export interface Universe {
  assets: OptimizeAsset[];
  /** Holdings left out, with the reason (no price yet, over the asset limit). */
  skipped: { symbol: string; reason: string }[];
  /** THB value the weights are fractions of (positive values only), as an exact decimal string. */
  totalValueThb: string;
}

/**
 * What the optimizer works with: every priced holding by its allocation group, all cash currencies
 * merged into one riskless "cash" line. Current weights use positive values only, so a negative cash
 * balance does not produce a negative weight.
 */
export function buildUniverse(holdings: HoldingView[]): Universe {
  const skipped: Universe["skipped"] = [];
  const risky: { h: HoldingView; value: Decimal }[] = [];
  let cash = new Decimal(0);
  for (const h of holdings) {
    if (h.assetClass === "cash") {
      if (h.valueThb !== null) cash = cash.add(h.valueThb);
      continue;
    }
    if (h.valueThb === null) {
      skipped.push({ symbol: h.displaySymbol, reason: "no price yet" });
      continue;
    }
    risky.push({ h, value: new Decimal(h.valueThb) });
  }
  risky.sort((a, b) => b.value.cmp(a.value));
  const hasCash = holdings.some((h) => h.assetClass === "cash");
  const room = MAX_ASSETS - (hasCash ? 1 : 0);
  for (const { h } of risky.slice(room)) skipped.push({ symbol: h.displaySymbol, reason: `over the ${MAX_ASSETS}-asset limit` });
  const kept = risky.slice(0, room);

  const positive = (v: Decimal) => Decimal.max(v, 0);
  const total = kept.reduce((s, r) => s.add(positive(r.value)), positive(cash));
  const weight = (v: Decimal) => (total.gt(0) ? positive(v).div(total).toDecimalPlaces(8).toNumber() : 0);

  const assets: OptimizeAsset[] = kept.map(({ h, value }) => ({
    id: h.assetId,
    symbol: h.displaySymbol,
    name: h.name,
    assetClass: h.allocationClass,
    currentWeight: weight(value),
  }));
  if (hasCash) {
    assets.push({ id: CASH_KEY, symbol: "Cash", name: "Cash in all currencies (risk-free)", assetClass: "cash", currentWeight: weight(cash) });
  }
  return { assets, skipped, totalValueThb: total.toFixed(2) };
}

const ratio = (percent: string) => new Decimal(percent).div(100).toNumber();

export interface QuantOptimizeIn {
  assets: { asset_id: string; asset_class: AssetClass }[];
  current_weights: Record<string, number>;
  objective: OptimizeParams["objective"];
  target?: number;
  returns_model: OptimizeParams["returnsModel"];
  risk_model: OptimizeParams["riskModel"];
  frequency: OptimizeParams["frequency"];
  lookback_years: OptimizeParams["lookbackYears"];
  risk_free_rate: number;
  bounds: Record<string, [number, number]>;
  class_bounds: Partial<Record<AssetClass, [number, number]>>;
  l2_gamma: number;
}

/** The /v1/optimize body. With includeCash off, cash leaves the universe (its weight is held at 0). */
export function toQuantRequest(assets: OptimizeAsset[], params: OptimizeParams, riskFreeRate: number): QuantOptimizeIn {
  const used = params.includeCash ? assets : assets.filter((a) => a.id !== CASH_KEY);
  const hrp = params.objective === "hrp";

  const bounds: Record<string, [number, number]> = {};
  if (!hrp && params.maxWeight !== "") {
    const hi = ratio(params.maxWeight);
    for (const a of used) if (a.id !== CASH_KEY) bounds[a.id] = [0, hi];
  }
  const classes = new Set(used.map((a) => a.assetClass));
  const classBounds: QuantOptimizeIn["class_bounds"] = {};
  if (!hrp) {
    for (const [cls, b] of Object.entries(params.classBounds) as [AssetClass, { min: string; max: string }][]) {
      if (!b || (b.min === "" && b.max === "")) continue;
      // A floor on a class the portfolio does not hold is impossible; a cap on it is moot.
      if (!classes.has(cls) && (b.min === "" || Number(b.min) === 0)) continue;
      classBounds[cls] = [b.min === "" ? 0 : ratio(b.min), b.max === "" ? 1 : ratio(b.max)];
    }
  }

  return {
    assets: used.map((a) => ({ asset_id: a.id, asset_class: a.assetClass })),
    current_weights: Object.fromEntries(used.filter((a) => a.currentWeight > 0).map((a) => [a.id, a.currentWeight])),
    objective: params.objective,
    ...(params.objective === "efficient_risk" || params.objective === "efficient_return"
      ? { target: ratio(params.target) }
      : {}),
    returns_model: params.returnsModel,
    risk_model: params.riskModel,
    frequency: params.frequency,
    lookback_years: params.lookbackYears,
    risk_free_rate: riskFreeRate,
    bounds,
    class_bounds: classBounds,
    l2_gamma: params.diversify && !hrp ? L2_GAMMA : 0,
  };
}
