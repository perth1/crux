import { z } from "zod";

import { GROUPABLE_CLASSES } from "@/lib/assets/meta";

/** Optimizer settings from the form, request/response of the quant service (PLAN.md §6.2, §6.7). */

export const OBJECTIVES = ["max_sharpe", "min_volatility", "efficient_risk", "efficient_return", "hrp"] as const;
export type Objective = (typeof OBJECTIVES)[number];

export const OBJECTIVE_LABEL: Record<Objective, string> = {
  max_sharpe: "Max Sharpe",
  min_volatility: "Min volatility",
  efficient_risk: "Max return at a target volatility",
  efficient_return: "Min volatility at a target return",
  hrp: "HRP (risk-based diversification)",
};

export const RETURNS_MODELS = ["mean_historical", "ema_historical", "capm"] as const;
export const RETURNS_MODEL_LABEL: Record<(typeof RETURNS_MODELS)[number], string> = {
  mean_historical: "Historical mean",
  ema_historical: "Recency-weighted mean (EMA)",
  capm: "CAPM",
};
export const RISK_MODELS = ["ledoit_wolf", "sample"] as const;
export const RISK_MODEL_LABEL: Record<(typeof RISK_MODELS)[number], string> = {
  ledoit_wolf: "Ledoit-Wolf shrinkage",
  sample: "Sample covariance",
};
export const FREQUENCIES = ["weekly", "daily"] as const;
export const FREQUENCY_LABEL: Record<(typeof FREQUENCIES)[number], string> = {
  weekly: "Weekly",
  daily: "Daily (days all markets are open)",
};
export const LOOKBACKS = [3, 5, 10] as const;

/** "" or 0–100 with up to 2 decimals. */
const Percent = z
  .string()
  .trim()
  .regex(/^$|^\d{1,3}(\.\d{1,2})?$/, "Enter 0–100, up to 2 decimals")
  .refine((v) => v === "" || Number(v) <= 100, "Enter 0–100");

const ClassBound = z.object({ min: Percent, max: Percent });

export const OptimizeParams = z
  .object({
    objective: z.enum(OBJECTIVES),
    /** Percent per year: volatility for efficient_risk, return for efficient_return. */
    target: Percent,
    returnsModel: z.enum(RETURNS_MODELS),
    riskModel: z.enum(RISK_MODELS),
    frequency: z.enum(FREQUENCIES),
    lookbackYears: z.union([z.literal(3), z.literal(5), z.literal(10)]),
    includeCash: z.boolean(),
    /** Cap per (non-cash) asset, percent; "" = none. */
    maxWeight: Percent,
    /** Spread weights out (L2 regularisation). */
    diversify: z.boolean(),
    classBounds: z.partialRecord(z.enum(GROUPABLE_CLASSES), ClassBound),
  })
  .superRefine((p, ctx) => {
    if ((p.objective === "efficient_risk" || p.objective === "efficient_return") && (p.target === "" || Number(p.target) <= 0)) {
      ctx.addIssue({ code: "custom", path: ["target"], message: "Enter the target as % a year" });
    }
    for (const [cls, b] of Object.entries(p.classBounds)) {
      if (b && b.min !== "" && b.max !== "" && Number(b.min) > Number(b.max)) {
        ctx.addIssue({ code: "custom", path: ["classBounds", cls], message: "Minimum is above maximum" });
      }
    }
    if (p.objective === "hrp" && (p.maxWeight !== "" || Object.values(p.classBounds).some((b) => b && (b.min !== "" || b.max !== "")))) {
      ctx.addIssue({ code: "custom", path: ["objective"], message: "HRP doesn't support weight limits. Clear them first." });
    }
  });
export type OptimizeParams = z.infer<typeof OptimizeParams>;

export const DEFAULT_PARAMS: OptimizeParams = {
  objective: "max_sharpe",
  target: "",
  returnsModel: "mean_historical",
  riskModel: "ledoit_wolf",
  frequency: "weekly",
  lookbackYears: 5,
  includeCash: true,
  maxWeight: "",
  diversify: false,
  classBounds: {},
};

const Perf = z.object({ exp_return: z.number(), volatility: z.number(), sharpe: z.number().nullable() });

/** What /v1/optimize returns. */
export const QuantOptimizeOut = z.object({
  data_as_of: z.string(),
  start: z.string(),
  frequency: z.enum(FREQUENCIES),
  observations: z.number(),
  weights: z.record(z.string(), z.number()),
  performance: Perf,
  frontier: z.array(z.object({ vol: z.number(), ret: z.number() })).max(200),
  current: Perf.nullable(),
  assets: z.record(z.string(), z.object({ exp_return: z.number(), volatility: z.number() })),
  excluded: z.record(z.string(), z.string()),
  warnings: z.array(z.string()).max(50),
});
export type QuantOptimizeOut = z.infer<typeof QuantOptimizeOut>;

export const CASH_KEY = "cash";

/** Labels travel with the result so a saved scenario stays readable after the holdings change. */
export const OptimizeAsset = z.object({
  id: z.string(),
  symbol: z.string().max(40),
  name: z.string().max(200),
  assetClass: z.enum(GROUPABLE_CLASSES),
  currentWeight: z.number(),
});
export type OptimizeAsset = z.infer<typeof OptimizeAsset>;

export const OptimizeView = z.object({
  params: OptimizeParams,
  riskFreeRate: z.number(),
  assets: z.array(OptimizeAsset).max(31),
  quant: QuantOptimizeOut,
});
export type OptimizeView = z.infer<typeof OptimizeView>;

export type RunResult = { status: "success"; view: OptimizeView } | { status: "error"; message: string };

const ERROR_MESSAGE: Record<string, string> = {
  INSUFFICIENT_DATA: "Not enough price history. At least one asset needs 3 years of prices.",
  INFEASIBLE_CONSTRAINTS: "No weights meet all the constraints. Try loosening the weight bounds or the target.",
  UNSUPPORTED_CONSTRAINTS: "HRP doesn't support weight limits. Clear them first.",
  NO_POSITIVE_EXCESS_RETURN:
    "No weights have an expected return above the risk-free rate, so there is no max Sharpe portfolio. Try another objective.",
  UNKNOWN_ASSET: "An asset has no price data",
};
export const quantErrorMessage = (code: string | undefined) =>
  (code && ERROR_MESSAGE[code]) ?? "Couldn't run the calculation. Please try again.";

export const ScenarioName = z.string().trim().min(1, "Name the scenario").max(80, "Up to 80 characters");
