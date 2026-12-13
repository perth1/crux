import Decimal from "decimal.js";

import type { AssetClass } from "@/lib/assets/meta";
import type { OptimizeAsset } from "@/lib/optimize/schema";

import type { MonteCarloParams, RiskParams } from "./schema";

interface PortfolioIn {
  assets: { asset_id: string; asset_class: AssetClass }[];
  weights: Record<string, number>;
  lookback_years: RiskParams["lookbackYears"];
  risk_free_rate: number;
}

export interface QuantRiskIn extends PortfolioIn {
  frequency: RiskParams["frequency"];
}

export interface QuantMonteCarloIn extends PortfolioIn {
  initial_value: number;
  monthly_contribution: number;
  horizon_years: MonteCarloParams["horizonYears"];
  n_paths: MonteCarloParams["nPaths"];
  method: MonteCarloParams["method"];
  seed?: number;
}

/** The portfolio as held: every asset of the universe, weights only where something is held. */
function portfolio(assets: OptimizeAsset[], lookbackYears: RiskParams["lookbackYears"], riskFreeRate: number): PortfolioIn {
  return {
    assets: assets.map((a) => ({ asset_id: a.id, asset_class: a.assetClass })),
    weights: Object.fromEntries(assets.filter((a) => a.currentWeight > 0).map((a) => [a.id, a.currentWeight])),
    lookback_years: lookbackYears,
    risk_free_rate: riskFreeRate,
  };
}

/** Whether anything is held: the quant service needs a positive weight somewhere. */
export const hasWeight = (assets: OptimizeAsset[]) => assets.some((a) => a.currentWeight > 0);

export function toRiskRequest(assets: OptimizeAsset[], params: RiskParams, riskFreeRate: number): QuantRiskIn {
  return { ...portfolio(assets, params.lookbackYears, riskFreeRate), frequency: params.frequency };
}

/**
 * The /v1/montecarlo body. Baht amounts become numbers only here, for the simulation (a statistical
 * estimate, not a ledger figure); they are rounded to satang first.
 */
export function toMonteCarloRequest(
  assets: OptimizeAsset[],
  totalValueThb: string,
  params: MonteCarloParams,
  riskFreeRate: number,
): QuantMonteCarloIn {
  const baht = (v: string) => new Decimal(v === "" ? 0 : v).toDecimalPlaces(2).toNumber();
  return {
    ...portfolio(assets, params.lookbackYears, riskFreeRate),
    initial_value: baht(totalValueThb),
    monthly_contribution: baht(params.monthlyContribution),
    horizon_years: params.horizonYears,
    n_paths: params.nPaths,
    method: params.method,
    ...(params.seed === "" ? {} : { seed: Number(params.seed) }),
  };
}
