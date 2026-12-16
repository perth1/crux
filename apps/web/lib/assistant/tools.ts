import Decimal from "decimal.js";
import { z } from "zod";

import { computeDrift, hasTargets, type HoldingValue, type Targets } from "@/lib/allocation/rebalance";
import { ASSET_CLASS_LABEL, GROUPABLE_CLASSES, type AssetClass } from "@/lib/assets/meta";
import { currentWeights, splitTargets, toBacktestRequest } from "@/lib/backtest/request";
import { BacktestParams, QuantBacktestOut, policyLabel } from "@/lib/backtest/schema";
import { formatDate, formatNumber, formatPercent, formatRatio, formatSignedChange, formatTHB } from "@/lib/format";
import { buildUniverse, toQuantRequest, type Universe } from "@/lib/optimize/request";
import {
  CASH_KEY,
  DEFAULT_PARAMS,
  FREQUENCY_LABEL,
  OBJECTIVE_LABEL,
  OptimizeParams,
  QuantOptimizeOut,
  type OptimizeAsset,
} from "@/lib/optimize/schema";
import type { PortfolioSummary } from "@/lib/portfolio/summary";
import type { QuantResult } from "@/lib/quant-client/call";
import { hasWeight, toMonteCarloRequest, toRiskRequest } from "@/lib/risk/request";
import { MC_METHOD_LABEL, QuantMonteCarloOut, QuantRiskOut, type RiskParams } from "@/lib/risk/schema";

import { GLOSSARY, lookupTerm } from "./glossary";
import { reweight } from "./simulate";

/**
 * The assistant's tools (PLAN.md §7.2). Every figure the model may quote comes out of here, already
 * formatted by lib/format (commas, 2 decimals), so the answer can copy it as is. The tools reach
 * data only through an AssistantBackend: on the server it is the signed-in user's portfolio (RLS)
 * and the quant service; in tests and the eval it is fixed data.
 */

export interface PortfolioContext {
  summary: PortfolioSummary;
  targets: Targets;
  riskFreeRate: number;
}

export type QuantPath = "/v1/risk" | "/v1/optimize" | "/v1/montecarlo" | "/v1/backtest";

export interface AssistantBackend {
  /** The portfolio the conversation is about, as it stands now. */
  portfolio(): Promise<PortfolioContext>;
  quant<T>(path: QuantPath, body: unknown, schema: z.ZodType<T>): Promise<QuantResult<T>>;
}

export type ToolOutcome = { ok: true; output: Record<string, unknown> } | { ok: false; error: string };

/** A function declaration in the shape Gemini takes (parametersJsonSchema). */
export interface ToolDeclaration {
  name: string;
  description: string;
  parametersJsonSchema: Record<string, unknown>;
}

export interface ToolSet {
  declarations: ToolDeclaration[];
  run(name: string, args: unknown): Promise<ToolOutcome>;
}

export const TOOL_LABEL: Record<string, string> = {
  get_portfolio_summary: "Reading the portfolio",
  get_risk_metrics: "Calculating risk",
  simulate_allocation_change: "Simulating an allocation change",
  run_optimizer: "Running the optimizer",
  run_monte_carlo: "Running Monte Carlo",
  run_backtest: "Running a backtest",
  explain_term: "Looking up a term",
};

/** Tools that analyse the portfolio; an answer that used one ends with the disclaimer. */
export const ANALYSIS_TOOLS = new Set(Object.keys(TOOL_LABEL).filter((n) => n !== "explain_term"));

// ---------- arguments ----------

const Lookback = z.coerce.number().pipe(z.union([z.literal(3), z.literal(5), z.literal(10)]));
const Frequency = z.enum(["weekly", "daily"]);
const Percent = z.coerce.number().min(0).max(100);

const RiskArgs = z.object({ frequency: Frequency.optional(), lookback_years: Lookback.optional() });
const SimulateArgs = z.object({
  changes: z
    .array(
      z.object({
        asset_class: z.enum(GROUPABLE_CLASSES).optional(),
        symbol: z.string().trim().min(1).max(40).optional(),
        weight_percent: Percent,
      }),
    )
    .min(1)
    .max(30),
  frequency: Frequency.optional(),
  lookback_years: Lookback.optional(),
});
const OptimizerArgs = z.object({
  objective: z.enum(["max_sharpe", "min_volatility", "efficient_risk", "efficient_return", "hrp"]).optional(),
  target_percent: z.coerce.number().positive().max(100).optional(),
  lookback_years: Lookback.optional(),
  max_weight_percent: z.coerce.number().positive().max(100).optional(),
  include_cash: z.boolean().optional(),
});
const MonteCarloArgs = z.object({
  horizon_years: z.coerce.number().pipe(z.union([z.literal(1), z.literal(3), z.literal(5), z.literal(10), z.literal(20)])).optional(),
  method: z.enum(["gbm_correlated", "bootstrap"]).optional(),
  monthly_contribution: z.coerce.number().min(0).max(10_000_000_000).optional(),
  lookback_years: Lookback.optional(),
});
const POLICIES = ["buy_and_hold", "monthly", "quarterly", "yearly", "threshold"] as const;
const BacktestArgs = z.object({
  weight_source: z.enum(["target", "current"]).optional(),
  policies: z.array(z.enum(POLICIES)).min(1).max(5).optional(),
  lookback_years: Lookback.optional(),
  cost_percent: z.coerce.number().min(0).max(2).optional(),
  band_percent: z.coerce.number().positive().max(50).optional(),
});
const ExplainArgs = z.object({ term: z.string().trim().min(1).max(80) });

const lookbackSchema = { type: "integer", enum: [3, 5, 10], description: "Lookback period in years; default 5" };
const frequencySchema = {
  type: "string",
  enum: ["weekly", "daily"],
  description: "Return frequency used for the calculation; default weekly",
};

export const TOOL_DECLARATIONS: ToolDeclaration[] = [
  {
    name: "get_portfolio_summary",
    description:
      "The portfolio now: total value, return, P/L, holdings with weights, weights by asset class against the user's targets, and drift",
    parametersJsonSchema: { type: "object", properties: {} },
  },
  {
    name: "get_risk_metrics",
    description:
      "Historical risk metrics of the portfolio at its current weights: annual return, volatility, Sharpe, Sortino, max drawdown, VaR/CVaR 95% and each asset's share of the risk",
    parametersJsonSchema: {
      type: "object",
      properties: { frequency: frequencySchema, lookback_years: lookbackSchema },
    },
  },
  {
    name: "simulate_allocation_change",
    description:
      "What-if: change the weight of asset classes or individual holdings (the rest are rescaled in proportion to sum to 100%) and compare risk metrics before and after",
    parametersJsonSchema: {
      type: "object",
      properties: {
        changes: {
          type: "array",
          description: "The new weights; give either asset_class or symbol in each item",
          items: {
            type: "object",
            properties: {
              asset_class: {
                type: "string",
                enum: [...GROUPABLE_CLASSES],
                description: "th_equity=Thai stocks us_equity=US stocks bond=bonds gold=gold crypto=crypto cash=cash",
              },
              symbol: { type: "string", description: "Symbol of a holding, e.g. PTT or BTC" },
              weight_percent: { type: "number", description: "New weight as % of the whole portfolio (0–100)" },
            },
            required: ["weight_percent"],
          },
        },
        frequency: frequencySchema,
        lookback_years: lookbackSchema,
      },
      required: ["changes"],
    },
  },
  {
    name: "run_optimizer",
    description:
      "Optimizer model weights over the assets held, compared with the current weights (a model based on past data)",
    parametersJsonSchema: {
      type: "object",
      properties: {
        objective: {
          type: "string",
          enum: ["max_sharpe", "min_volatility", "efficient_risk", "efficient_return", "hrp"],
          description: "Objective; default max_sharpe. efficient_risk/efficient_return need target_percent",
        },
        target_percent: { type: "number", description: "Target volatility (efficient_risk) or return (efficient_return), % a year" },
        lookback_years: lookbackSchema,
        max_weight_percent: { type: "number", description: "Maximum weight per asset (%); not used by hrp" },
        include_cash: { type: "boolean", description: "Include cash; default true" },
      },
    },
  },
  {
    name: "run_monte_carlo",
    description:
      "Monte Carlo simulation of the future portfolio value at the current weights: median, P5–P95 range, VaR/CVaR 95% and probability of a loss against the total invested",
    parametersJsonSchema: {
      type: "object",
      properties: {
        horizon_years: { type: "integer", enum: [1, 3, 5, 10, 20], description: "Horizon in years; default 1" },
        method: {
          type: "string",
          enum: ["gbm_correlated", "bootstrap"],
          description: "gbm_correlated (default) or bootstrap",
        },
        monthly_contribution: { type: "number", description: "Monthly contribution (THB); default 0" },
        lookback_years: lookbackSchema,
      },
    },
  },
  {
    name: "run_backtest",
    description:
      "Backtest of rebalancing policies (buy and hold, calendar, drift band) with transaction costs, on past data",
    parametersJsonSchema: {
      type: "object",
      properties: {
        weight_source: {
          type: "string",
          enum: ["target", "current"],
          description: "target = the user's target weights (default when set), current = the weights held now",
        },
        policies: {
          type: "array",
          items: { type: "string", enum: [...POLICIES] },
          description: "Policies to compare; default buy_and_hold, quarterly, yearly, threshold",
        },
        lookback_years: lookbackSchema,
        cost_percent: { type: "number", description: "Cost as % of the value traded; default 0.15" },
        band_percent: { type: "number", description: "Band for the threshold policy (percentage points); default from the portfolio" },
      },
    },
  },
  {
    name: "explain_term",
    description: "Definition of a finance or analysis term from the app's glossary, e.g. Sharpe, VaR, Drift, HRP",
    parametersJsonSchema: {
      type: "object",
      properties: { term: { type: "string", description: "The term to explain (English or Thai)" } },
      required: ["term"],
    },
  },
];

// ---------- formatting helpers ----------

const pct = (v: number | string | null | undefined) => (v === null || v === undefined ? "n/a" : formatPercent(v));
const signedPct = (v: number | string) => formatSignedChange(v, "percent").text;
const signedThb = (v: number | string) => formatSignedChange(v, "thb").text;
const ratio = (v: number | null) => (v === null ? "n/a (zero volatility)" : formatRatio(v));
const thb = (v: number | string) => formatTHB(v);
const date = (iso: string) => formatDate(iso);

function symbols(assets: readonly OptimizeAsset[]) {
  const map = new Map(assets.map((a) => [a.id, a.id === CASH_KEY ? "Cash" : a.symbol]));
  return (id: string) => map.get(id) ?? id;
}

function excludedList(excluded: Record<string, string>, symbolOf: (id: string) => string) {
  return Object.entries(excluded).map(([id, reason]) => ({ symbol: symbolOf(id), reason }));
}

function dataNotes(universe: Universe, quant: { excluded: Record<string, string>; warnings: string[] }, symbolOf: (id: string) => string) {
  return {
    excluded: [...universe.skipped, ...excludedList(quant.excluded, symbolOf)],
    warnings: quant.warnings,
  };
}

const ERR_NOTHING_HELD = "No priced assets to calculate yet";
const fail = (error: string): ToolOutcome => ({ ok: false, error });
const done = (output: Record<string, unknown>): ToolOutcome => ({ ok: true, output });

function riskParams(args: { frequency?: RiskParams["frequency"]; lookback_years?: RiskParams["lookbackYears"] }): RiskParams {
  return { frequency: args.frequency ?? "weekly", lookbackYears: args.lookback_years ?? 5 };
}

function presentRisk(quant: QuantRiskOut, universe: Universe, valueThb: string, params: RiskParams) {
  const symbolOf = symbols(universe.assets);
  const m = quant.metrics;
  const unit = quant.frequency === "weekly" ? "week" : "day";
  const baht = (loss: number) => thb(new Decimal(valueThb).mul(loss).toDecimalPlaces(2).toString());
  return {
    data_as_of: date(quant.data_as_of),
    period: `${date(quant.start)} to ${date(quant.data_as_of)} (${FREQUENCY_LABEL[quant.frequency]}, ${params.lookbackYears}-year lookback)`,
    annual_return_cagr: pct(m.annual_return),
    volatility_annual: pct(m.volatility),
    sharpe: ratio(m.sharpe),
    sortino: ratio(m.sortino),
    max_drawdown: {
      depth: pct(m.max_drawdown.depth),
      peak: date(m.max_drawdown.peak),
      trough: date(m.max_drawdown.trough),
      recovery: m.max_drawdown.recovery ? date(m.max_drawdown.recovery) : "not yet recovered",
    },
    [`var95_per_${quant.frequency === "weekly" ? "week" : "day"}`]: `${pct(m.var95)} per ${unit} (about ${baht(m.var95)} of the ${thb(valueThb)} portfolio)`,
    [`cvar95_per_${quant.frequency === "weekly" ? "week" : "day"}`]: `${pct(m.cvar95)} per ${unit} (about ${baht(m.cvar95)})`,
    best_period: `${signedPct(m.best_period)} in one ${unit}`,
    worst_period: `${signedPct(m.worst_period)} in one ${unit}`,
    // One self-contained line per symbol (largest share first): with an array of objects the model
    // has quoted one asset's weight next to another's risk share.
    risk_contribution_by_symbol: Object.fromEntries(
      Object.entries(quant.assets)
        .sort(([, a], [, b]) => b.share - a.share)
        .map(([id, a]) => {
          const s = symbolOf(id);
          return [s, `${s}: ${pct(a.share)} of portfolio risk (weight ${pct(a.weight)}, annual volatility ${pct(a.volatility)})`];
        }),
    ),
    ...dataNotes(universe, quant, symbolOf),
  };
}

function holdingValues(summary: PortfolioSummary): HoldingValue[] {
  return summary.holdings.map((h) => ({
    assetId: h.assetId,
    displaySymbol: h.assetClass === "cash" ? `Cash ${h.currency}` : h.displaySymbol,
    name: h.name,
    assetClass: h.allocationClass,
    catalogClass: h.assetClass,
    isCash: h.assetClass === "cash",
    quantity: h.quantity,
    valueThb: h.valueThb,
  }));
}

// ---------- the tools ----------

export function createTools(backend: AssistantBackend): ToolSet {
  let context: Promise<PortfolioContext> | null = null;
  // One read of the portfolio per message, however many tools use it.
  const portfolio = () => (context ??= backend.portfolio());

  async function held() {
    const ctx = await portfolio();
    return { ctx, universe: buildUniverse(ctx.summary.holdings) };
  }

  const handlers: Record<string, (args: unknown) => Promise<ToolOutcome>> = {
    async get_portfolio_summary() {
      const { summary: s, targets } = await portfolio();
      const targeted = hasTargets(targets.weights);
      const holdings = [...s.holdings]
        .filter((h) => !new Decimal(h.quantity).isZero())
        .sort((a, b) => new Decimal(b.valueThb ?? 0).cmp(a.valueThb ?? 0))
        .slice(0, 30)
        .map((h) => ({
          symbol: h.assetClass === "cash" ? `Cash ${h.currency}` : h.displaySymbol,
          name: h.name,
          asset_class: ASSET_CLASS_LABEL[h.allocationClass],
          value: h.valueThb === null ? "no price yet" : thb(h.valueThb),
          weight: pct(h.weight),
          ...(h.unrealizedPct === null ? {} : { unrealized_pl_pct: signedPct(h.unrealizedPct) }),
        }));
      return done({
        data_as_of: s.dataAsOf ? date(s.dataAsOf) : "no price yet",
        total_value: thb(s.valueThb),
        net_invested: thb(s.netInvestedThb),
        total_return: signedThb(s.totalReturnThb),
        ...(s.totalReturnPct === null ? {} : { total_return_pct: signedPct(s.totalReturnPct) }),
        unrealized_pl: signedThb(s.unrealizedThb),
        realized_pl: signedThb(s.realizedThb),
        dividends: thb(s.dividendsThb),
        holdings,
        targets_set: targeted,
        rebalance_band: `±${pct(targets.band)}`,
        allocation: computeDrift(holdingValues(s), targets).map((r) => ({
          asset_class: ASSET_CLASS_LABEL[r.assetClass],
          value: thb(r.valueThb),
          weight: pct(r.weight),
          ...(targeted ? { target: pct(r.target), drift: signedPct(r.drift), out_of_band: r.outOfBand } : {}),
        })),
        ...(s.unpriced.length ? { unpriced: s.unpriced } : {}),
      });
    },

    async get_risk_metrics(raw) {
      const args = RiskArgs.safeParse(raw ?? {});
      if (!args.success) return fail("Invalid parameters");
      const { ctx, universe } = await held();
      if (!hasWeight(universe.assets)) return fail(ERR_NOTHING_HELD);
      const params = riskParams(args.data);
      const quant = await backend.quant("/v1/risk", toRiskRequest(universe.assets, params, ctx.riskFreeRate), QuantRiskOut);
      if (!quant.ok) return fail(quant.message);
      return done({
        risk_free_rate: pct(ctx.riskFreeRate),
        ...presentRisk(quant.data, universe, universe.totalValueThb, params),
      });
    },

    async simulate_allocation_change(raw) {
      const args = SimulateArgs.safeParse(raw ?? {});
      if (!args.success) return fail("Invalid parameters: give at least one change, with weight_percent 0–100");
      const { ctx, universe } = await held();
      if (!hasWeight(universe.assets)) return fail(ERR_NOTHING_HELD);
      const changed = reweight(
        universe.assets,
        args.data.changes.map((c) => ({ assetClass: c.asset_class, symbol: c.symbol, weightPercent: c.weight_percent })),
      );
      if (!changed.ok) return fail(changed.message);
      const params = riskParams(args.data);
      const [before, after] = await Promise.all([
        backend.quant("/v1/risk", toRiskRequest(universe.assets, params, ctx.riskFreeRate), QuantRiskOut),
        backend.quant("/v1/risk", toRiskRequest(changed.assets, params, ctx.riskFreeRate), QuantRiskOut),
      ]);
      if (!before.ok) return fail(before.message);
      if (!after.ok) return fail(after.message);

      const byClass = (assets: OptimizeAsset[]) => {
        const out = new Map<AssetClass, Decimal>();
        for (const a of assets) out.set(a.assetClass, (out.get(a.assetClass) ?? new Decimal(0)).add(a.currentWeight));
        return out;
      };
      const b = byClass(universe.assets);
      const a = byClass(changed.assets);
      const m0 = before.data.metrics;
      const m1 = after.data.metrics;
      const pp = (x: number, y: number) => signedPct(new Decimal(y).sub(x).toNumber());
      const diff = (x: number | null, y: number | null) =>
        x === null || y === null ? "n/a" : formatSignedChange(new Decimal(formatRatio(y)).sub(formatRatio(x)).toNumber()).text;
      // Every row carries its change, so the answer never has to subtract.
      const row = (label: string, x: string, y: string, change: string) => ({ metric: label, before: x, after: y, change });
      return done({
        note: "Assets not named were rescaled in proportion to sum to 100%; weights are held fixed over the whole period",
        period: `${date(after.data.start)} to ${date(after.data.data_as_of)} (${FREQUENCY_LABEL[after.data.frequency]}, ${params.lookbackYears}-year lookback)`,
        data_as_of: date(after.data.data_as_of),
        comparison: [
          row("Annual return (CAGR)", pct(m0.annual_return), pct(m1.annual_return), pp(m0.annual_return, m1.annual_return)),
          row("Annual volatility", pct(m0.volatility), pct(m1.volatility), pp(m0.volatility, m1.volatility)),
          row("Sharpe ratio", ratio(m0.sharpe), ratio(m1.sharpe), diff(m0.sharpe, m1.sharpe)),
          row("Sortino ratio", ratio(m0.sortino), ratio(m1.sortino), diff(m0.sortino, m1.sortino)),
          row("Max drawdown", pct(m0.max_drawdown.depth), pct(m1.max_drawdown.depth), pp(m0.max_drawdown.depth, m1.max_drawdown.depth)),
          row(`VaR 95% per ${after.data.frequency === "weekly" ? "week" : "day"}`, pct(m0.var95), pct(m1.var95), pp(m0.var95, m1.var95)),
        ],
        weights_by_class: [...new Set([...b.keys(), ...a.keys()])].map((cls) => ({
          asset_class: ASSET_CLASS_LABEL[cls],
          before: pct((b.get(cls) ?? new Decimal(0)).toNumber()),
          after: pct((a.get(cls) ?? new Decimal(0)).toNumber()),
          change: pp((b.get(cls) ?? new Decimal(0)).toNumber(), (a.get(cls) ?? new Decimal(0)).toNumber()),
        })),
        weights_by_asset: changed.assets.map((x, i) => ({
          symbol: x.id === CASH_KEY ? "Cash" : x.symbol,
          before: pct(universe.assets[i]!.currentWeight),
          after: pct(x.currentWeight),
        })),
        ...dataNotes(universe, after.data, symbols(universe.assets)),
      });
    },

    async run_optimizer(raw) {
      const args = OptimizerArgs.safeParse(raw ?? {});
      if (!args.success) return fail("Invalid parameters");
      const objective = args.data.objective ?? "max_sharpe";
      const parsed = OptimizeParams.safeParse({
        ...DEFAULT_PARAMS,
        objective,
        target: args.data.target_percent === undefined ? "" : new Decimal(args.data.target_percent).toDecimalPlaces(2).toString(),
        lookbackYears: args.data.lookback_years ?? 5,
        includeCash: args.data.include_cash ?? true,
        maxWeight:
          args.data.max_weight_percent === undefined || objective === "hrp"
            ? ""
            : new Decimal(args.data.max_weight_percent).toDecimalPlaces(2).toString(),
      });
      if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Invalid parameters");
      const { ctx, universe } = await held();
      const body = toQuantRequest(universe.assets, parsed.data, ctx.riskFreeRate);
      if (body.assets.length === 0) return fail(ERR_NOTHING_HELD);
      const quant = await backend.quant("/v1/optimize", body, QuantOptimizeOut);
      if (!quant.ok) return fail(quant.message);
      const q = quant.data;
      const symbolOf = symbols(universe.assets);
      const perf = (p: { exp_return: number; volatility: number; sharpe: number | null }) => ({
        expected_return_annual: pct(p.exp_return),
        volatility_annual: pct(p.volatility),
        sharpe: ratio(p.sharpe),
      });
      const used = universe.assets.filter((a) => body.assets.some((b) => b.asset_id === a.id));
      return done({
        note: "Model weights from past data; expected returns are highly uncertain. Not investment advice",
        objective: OBJECTIVE_LABEL[objective],
        data_as_of: date(q.data_as_of),
        period: `${date(q.start)} to ${date(q.data_as_of)} (${FREQUENCY_LABEL[q.frequency]}, ${parsed.data.lookbackYears}-year lookback)`,
        model_portfolio: perf(q.performance),
        ...(q.current ? { current_portfolio: perf(q.current) } : {}),
        weights: used
          .map((a) => ({ a, w: q.weights[a.id] ?? 0 }))
          .sort((x, y) => y.w - x.w)
          .map(({ a, w }) => ({
            symbol: symbolOf(a.id),
            current_weight: pct(a.currentWeight),
            model_weight: pct(w),
            difference: signedPct(new Decimal(w).sub(a.currentWeight).toNumber()),
          })),
        ...dataNotes(universe, q, symbolOf),
      });
    },

    async run_monte_carlo(raw) {
      const args = MonteCarloArgs.safeParse(raw ?? {});
      if (!args.success) return fail("Invalid parameters");
      const { ctx, universe } = await held();
      if (!hasWeight(universe.assets)) return fail(ERR_NOTHING_HELD);
      const monthly = args.data.monthly_contribution ?? 0;
      const params = {
        method: args.data.method ?? "gbm_correlated",
        horizonYears: args.data.horizon_years ?? 1,
        nPaths: 10_000,
        lookbackYears: args.data.lookback_years ?? 5,
        monthlyContribution: monthly > 0 ? new Decimal(monthly).toDecimalPlaces(2).toFixed(2) : "",
        seed: "",
      } as const;
      const body = toMonteCarloRequest(universe.assets, universe.totalValueThb, params, ctx.riskFreeRate);
      const quant = await backend.quant("/v1/montecarlo", body, QuantMonteCarloOut);
      if (!quant.ok) return fail(quant.message);
      const q = quant.data;
      const s = q.stats;
      const money = (v: number) => thb(new Decimal(v).toDecimalPlaces(2).toString());
      return done({
        note: "A simulation from the behaviour of past returns, holding today's weights fixed. Not a forecast",
        method: MC_METHOD_LABEL[q.method],
        paths: formatNumber(q.n_paths, 0),
        horizon_years: q.horizon_years,
        seed: String(q.seed),
        data_period: `${date(q.start)} to ${date(q.data_as_of)}`,
        initial_value: thb(universe.totalValueThb),
        monthly_contribution: thb(monthly),
        total_contributions: thb(new Decimal(monthly).mul(12).mul(q.horizon_years).toDecimalPlaces(2).toString()),
        total_invested: money(s.invested),
        median_final_value: money(s.median),
        mean_final_value: money(s.mean),
        p5_final_value: money(s.p5),
        p95_final_value: money(s.p95),
        var95: `${money(s.var95)} (loss against the total invested that 95% of paths do not exceed)`,
        cvar95: `${money(s.cvar95)} (average loss in the worst 5% of paths)`,
        probability_of_loss: pct(s.prob_loss),
        ...dataNotes(universe, q, symbols(universe.assets)),
      });
    },

    async run_backtest(raw) {
      const args = BacktestArgs.safeParse(raw ?? {});
      if (!args.success) return fail("Invalid parameters");
      const { ctx, universe } = await held();
      const split = hasTargets(ctx.targets.weights) ? splitTargets(universe.assets, ctx.targets.weights) : null;
      const source = args.data.weight_source ?? (split ? "target" : "current");
      if (source === "target" && !split) return fail("No target allocation is set, or no assets are held in the target classes. Try weight_source = current");
      const weights = source === "target" ? split!.weights : currentWeights(universe.assets);
      if (!universe.assets.some((a) => a.id !== CASH_KEY && (weights[a.id] ?? 0) > 0)) {
        return fail("The weights need at least one risky asset");
      }
      const policies = new Set(args.data.policies ?? ["buy_and_hold", "quarterly", "yearly", "threshold"]);
      const capital = new Decimal(universe.totalValueThb);
      const parsed = BacktestParams.safeParse({
        weightSource: source,
        frequency: "weekly",
        lookbackYears: args.data.lookback_years ?? 5,
        initialCapital: capital.gt(0) ? capital.toFixed(2) : "1000000.00",
        costPercent: new Decimal(args.data.cost_percent ?? 0.15).toDecimalPlaces(2).toString(),
        buyAndHold: policies.has("buy_and_hold"),
        calendars: (["monthly", "quarterly", "yearly"] as const).filter((c) => policies.has(c)),
        threshold: policies.has("threshold"),
        band: new Decimal(args.data.band_percent ?? new Decimal(ctx.targets.band || "0.05").mul(100).toNumber())
          .toDecimalPlaces(2)
          .toString(),
      });
      if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Invalid parameters");
      const body = toBacktestRequest(universe.assets, weights, parsed.data, ctx.riskFreeRate);
      const quant = await backend.quant("/v1/backtest", body, QuantBacktestOut);
      if (!quant.ok) return fail(quant.message);
      const q = quant.data;
      const symbolOf = symbols(universe.assets);
      return done({
        note: "Simulated on past data; no guarantee of future results",
        weights_used: source === "target" ? "the user's target allocation" : "the weights held now",
        data_as_of: date(q.data_as_of),
        period: `${date(q.start)} to ${date(q.data_as_of)} (${FREQUENCY_LABEL[q.frequency]})`,
        initial_capital: thb(parsed.data.initialCapital),
        cost: `${formatNumber(parsed.data.costPercent)}% of the value traded`,
        weights: Object.entries(q.weights)
          .sort(([, x], [, y]) => y - x)
          .map(([id, w]) => ({ symbol: symbolOf(id), weight: pct(w) })),
        ...(source === "target" && split!.dropped.length
          ? { classes_without_holdings: split!.dropped.map((c) => ASSET_CLASS_LABEL[c]) }
          : {}),
        policies: q.policies.map((p) => ({
          policy: policyLabel(p),
          final_value: thb(new Decimal(p.final_value).toDecimalPlaces(2).toString()),
          total_return: signedPct(p.total_return),
          cagr: pct(p.cagr),
          volatility_annual: pct(p.volatility),
          sharpe: ratio(p.sharpe),
          max_drawdown: pct(p.max_drawdown.depth),
          rebalances: p.rebalances,
          annual_turnover: pct(p.annual_turnover),
          total_cost: thb(new Decimal(p.total_cost).toDecimalPlaces(2).toString()),
        })),
        ...dataNotes(universe, q, symbolOf),
      });
    },

    async explain_term(raw) {
      const args = ExplainArgs.safeParse(raw ?? {});
      if (!args.success) return fail("Give a term");
      const entry = lookupTerm(args.data.term);
      if (!entry) {
        return fail(`Not in the glossary. Terms available: ${GLOSSARY.map((e) => e.term).join(", ")}`);
      }
      return done({ term: entry.term, definition: entry.definition });
    },
  };

  return {
    declarations: TOOL_DECLARATIONS,
    async run(name, args) {
      const handler = handlers[name];
      if (!handler) return fail(`No tool named ${name}`);
      try {
        return await handler(args);
      } catch (err) {
        console.error(`assistant tool ${name} failed`, err);
        return fail("Could not load the data. Please try again.");
      }
    },
  };
}
