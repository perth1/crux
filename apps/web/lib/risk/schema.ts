import { z } from "zod";

import { FREQUENCIES, OptimizeAsset } from "@/lib/optimize/schema";

/** Risk metrics and Monte Carlo: settings, quant service replies (PLAN.md §6.4, §6.6). */

export const LOOKBACKS = [3, 5, 10] as const;
const Lookback = z.union([z.literal(3), z.literal(5), z.literal(10)]);

export const RiskParams = z.object({
  frequency: z.enum(FREQUENCIES),
  lookbackYears: Lookback,
});
export type RiskParams = z.infer<typeof RiskParams>;
export const DEFAULT_RISK_PARAMS: RiskParams = { frequency: "weekly", lookbackYears: 5 };

export const MC_METHODS = ["gbm_correlated", "bootstrap"] as const;
export const MC_METHOD_LABEL: Record<(typeof MC_METHODS)[number], string> = {
  gbm_correlated: "Normal returns with correlation (GBM, Cholesky)",
  bootstrap: "Resample real past weeks (bootstrap)",
};
export const HORIZONS = [1, 3, 5, 10, 20] as const;
export const PATH_COUNTS = [1_000, 5_000, 10_000] as const;
const MAX_SEED = 4_294_967_295;
const MAX_CONTRIBUTION = 10_000_000_000;

export const MonteCarloParams = z.object({
  method: z.enum(MC_METHODS),
  horizonYears: z.union([z.literal(1), z.literal(3), z.literal(5), z.literal(10), z.literal(20)]),
  nPaths: z.union([z.literal(1_000), z.literal(5_000), z.literal(10_000)]),
  lookbackYears: Lookback,
  /** THB per month, "" = none. */
  monthlyContribution: z
    .string()
    .trim()
    .regex(/^$|^\d{1,11}(\.\d{1,2})?$/, "Enter an amount, up to 2 decimals")
    .refine((v) => v === "" || Number(v) <= MAX_CONTRIBUTION, "Amount is too large"),
  /** "" = a new random seed each run. */
  seed: z
    .string()
    .trim()
    .regex(/^$|^\d{1,10}$/, "Enter a positive whole number")
    .refine((v) => v === "" || Number(v) <= MAX_SEED, `Up to ${MAX_SEED.toLocaleString("en-US")}`),
});
export type MonteCarloParams = z.infer<typeof MonteCarloParams>;
export const DEFAULT_MC_PARAMS: MonteCarloParams = {
  method: "gbm_correlated",
  horizonYears: 1,
  nPaths: 10_000,
  lookbackYears: 5,
  monthlyContribution: "",
  seed: "",
};

const DataInfo = {
  data_as_of: z.string(),
  start: z.string(),
  frequency: z.enum(FREQUENCIES),
  observations: z.number(),
  weights: z.record(z.string(), z.number()),
  excluded: z.record(z.string(), z.string()),
  warnings: z.array(z.string()).max(50),
};

const QuantGarch = z.object({
  omega: z.number(),
  alpha: z.number(),
  beta: z.number(),
  persistence: z.number(),
  half_life_days: z.number().nullable(),
  long_run_vol: z.number(),
  current_vol: z.number(),
  sample_vol: z.number(),
  horizons: z.array(z.object({ days: z.number().int(), vol: z.number() })).max(10),
  path: z.array(z.number()).max(260),
  history: z.array(z.object({ date: z.string(), vol: z.number() })).max(260),
  observations: z.number().int(),
});
export type QuantGarch = z.infer<typeof QuantGarch>;

/** What /v1/risk returns. Ratios are fractions; var95/cvar95 are one-period losses (positive). */
export const QuantRiskOut = z.object({
  ...DataInfo,
  metrics: z.object({
    annual_return: z.number(),
    volatility: z.number(),
    sharpe: z.number().nullable(),
    sortino: z.number().nullable(),
    max_drawdown: z.object({
      depth: z.number(),
      peak: z.string(),
      trough: z.string(),
      recovery: z.string().nullable(),
    }),
    var95: z.number(),
    cvar95: z.number(),
    best_period: z.number(),
    worst_period: z.number(),
  }),
  assets: z.record(
    z.string(),
    z.object({
      weight: z.number(),
      annual_return: z.number(),
      volatility: z.number(),
      marginal: z.number(),
      contribution: z.number(),
      share: z.number(),
    }),
  ),
  correlation: z.object({
    ids: z.array(z.string()).max(30),
    matrix: z.array(z.array(z.number().nullable()).max(30)).max(30),
  }),
  /** GARCH(1,1) on daily portfolio returns; volatilities annualised. Optional for older quant builds. */
  garch: QuantGarch.nullable().optional(),
  garch_note: z.string().nullable().optional(),
});
export type QuantRiskOut = z.infer<typeof QuantRiskOut>;

/** What /v1/montecarlo returns. Values are THB. */
export const QuantMonteCarloOut = z.object({
  ...DataInfo,
  method: z.enum(MC_METHODS),
  seed: z.number().int(),
  n_paths: z.number().int(),
  horizon_years: z.number().int(),
  periods_per_year: z.number().int(),
  fan: z
    .array(
      z.object({
        step: z.number(),
        years: z.number(),
        invested: z.number(),
        p5: z.number(),
        p25: z.number(),
        p50: z.number(),
        p75: z.number(),
        p95: z.number(),
      }),
    )
    .max(400),
  histogram: z.object({ edges: z.array(z.number()).max(101), counts: z.array(z.number()).max(100) }),
  stats: z.object({
    invested: z.number(),
    mean: z.number(),
    median: z.number(),
    p5: z.number(),
    p95: z.number(),
    var95: z.number(),
    cvar95: z.number(),
    prob_loss: z.number(),
  }),
});
export type QuantMonteCarloOut = z.infer<typeof QuantMonteCarloOut>;

/** Labels travel with the result so it reads the same after the holdings change. */
export interface RiskView {
  params: RiskParams;
  riskFreeRate: number;
  /** Portfolio value the VaR in baht is read against (exact decimal string). */
  totalValueThb: string;
  assets: OptimizeAsset[];
  quant: QuantRiskOut;
}

export interface MonteCarloView {
  params: MonteCarloParams;
  riskFreeRate: number;
  assets: OptimizeAsset[];
  quant: QuantMonteCarloOut;
}

export type ActionResult<T> = { status: "success"; view: T } | { status: "error"; message: string };
