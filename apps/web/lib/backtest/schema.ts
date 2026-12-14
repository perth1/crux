import { z } from "zod";

import { formatNumber } from "@/lib/format";
import { FREQUENCIES, OptimizeAsset } from "@/lib/optimize/schema";

/** Rebalancing backtest: settings, quant service reply (PLAN.md §6.3). */

export const WEIGHT_SOURCES = ["target", "current"] as const;
export const WEIGHT_SOURCE_LABEL: Record<(typeof WEIGHT_SOURCES)[number], string> = {
  target: "Target allocation",
  current: "Current weights",
};
export const CALENDARS = ["monthly", "quarterly", "yearly"] as const;
export type Calendar = (typeof CALENDARS)[number];
export const LOOKBACKS = [3, 5, 10] as const;

const Money = z
  .string()
  .trim()
  .regex(/^\d{1,12}(\.\d{1,2})?$/, "Enter an amount, up to 2 decimals")
  .refine((v) => Number(v) > 0, "Enter an amount above 0")
  .refine((v) => Number(v) <= 1e12, "Amount is too large");
const Percent = (max: number, message: string) =>
  z
    .string()
    .trim()
    .regex(/^\d{1,3}(\.\d{1,2})?$/, message)
    .refine((v) => Number(v) <= max, message);

export const BacktestParams = z
  .object({
    weightSource: z.enum(WEIGHT_SOURCES),
    frequency: z.enum(FREQUENCIES),
    lookbackYears: z.union([z.literal(3), z.literal(5), z.literal(10)]),
    /** THB. */
    initialCapital: Money,
    /** Percent of the value traded, e.g. "0.10" = 10 bps. */
    costPercent: Percent(2, "Enter 0–2%, up to 2 decimals"),
    buyAndHold: z.boolean(),
    calendars: z.array(z.enum(CALENDARS)).max(3),
    threshold: z.boolean(),
    /** Percentage points either side of a target. */
    band: z.string().trim(),
  })
  .superRefine((p, ctx) => {
    if (!p.buyAndHold && p.calendars.length === 0 && !p.threshold) {
      ctx.addIssue({ code: "custom", path: ["buyAndHold"], message: "Choose at least one policy" });
    }
    if (p.threshold) {
      const ok = /^\d{1,2}(\.\d{1,2})?$/.test(p.band) && Number(p.band) > 0 && Number(p.band) <= 50;
      if (!ok) ctx.addIssue({ code: "custom", path: ["band"], message: "Enter a band of 0.01–50 pts" });
    }
  });
export type BacktestParams = z.infer<typeof BacktestParams>;

/** What /v1/backtest returns. Values are THB, ratios are fractions. */
export const QuantBacktestOut = z.object({
  data_as_of: z.string(),
  start: z.string(),
  frequency: z.enum(FREQUENCIES),
  observations: z.number(),
  weights: z.record(z.string(), z.number()),
  excluded: z.record(z.string(), z.string()),
  warnings: z.array(z.string()).max(50),
  initial_capital: z.number(),
  cost_bps: z.number(),
  dates: z.array(z.string()).max(500),
  policies: z
    .array(
      z.object({
        key: z.string(),
        kind: z.enum(["none", "calendar", "threshold"]),
        frequency: z.enum(CALENDARS).nullable(),
        band: z.number().nullable(),
        final_value: z.number(),
        total_return: z.number(),
        cagr: z.number(),
        volatility: z.number(),
        sharpe: z.number().nullable(),
        sortino: z.number().nullable(),
        max_drawdown: z.object({
          depth: z.number(),
          peak: z.string(),
          trough: z.string(),
          recovery: z.string().nullable(),
        }),
        rebalances: z.number().int(),
        turnover: z.number(),
        annual_turnover: z.number(),
        total_cost: z.number(),
        final_weights: z.record(z.string(), z.number()),
        values: z.array(z.number()).max(500),
      }),
    )
    .max(6),
});
export type QuantBacktestOut = z.infer<typeof QuantBacktestOut>;
export type PolicyOut = QuantBacktestOut["policies"][number];

const CALENDAR_LABEL: Record<Calendar, string> = {
  monthly: "Rebalance monthly",
  quarterly: "Rebalance quarterly",
  yearly: "Rebalance annually",
};

export function policyLabel(p: Pick<PolicyOut, "kind" | "frequency" | "band">): string {
  if (p.kind === "calendar" && p.frequency) return CALENDAR_LABEL[p.frequency];
  if (p.kind === "threshold" && p.band !== null) return `When drift exceeds ±${formatNumber(p.band * 100)} pts`;
  return "Buy and hold (no rebalancing)";
}

export interface BacktestView {
  params: BacktestParams;
  riskFreeRate: number;
  /** The assets with the target weight each was given (currentWeight stays the holding's own). */
  assets: (OptimizeAsset & { targetWeight: number })[];
  /** Classes that had a target but nothing held to stand for them. */
  droppedClasses: string[];
  quant: QuantBacktestOut;
}

export type BacktestResult = { status: "success"; view: BacktestView } | { status: "error"; message: string };
