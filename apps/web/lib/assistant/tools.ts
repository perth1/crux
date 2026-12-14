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
  get_portfolio_summary: "อ่านข้อมูลพอร์ต",
  get_risk_metrics: "คำนวณความเสี่ยง",
  simulate_allocation_change: "จำลองการเปลี่ยนสัดส่วน",
  run_optimizer: "คำนวณ Optimizer",
  run_monte_carlo: "จำลอง Monte Carlo",
  run_backtest: "ทดสอบย้อนหลัง",
  explain_term: "ค้นคำอธิบายศัพท์",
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

const lookbackSchema = { type: "integer", enum: [3, 5, 10], description: "ช่วงข้อมูลย้อนหลัง (ปี) ค่าเริ่มต้น 5" };
const frequencySchema = {
  type: "string",
  enum: ["weekly", "daily"],
  description: "ความถี่ของผลตอบแทนที่ใช้คำนวณ ค่าเริ่มต้น weekly",
};

export const TOOL_DECLARATIONS: ToolDeclaration[] = [
  {
    name: "get_portfolio_summary",
    description:
      "ข้อมูลพอร์ตปัจจุบัน: มูลค่ารวม ผลตอบแทน กำไรขาดทุน สินทรัพย์ที่ถือพร้อมน้ำหนัก สัดส่วนรายกลุ่มเทียบเป้าหมายที่ผู้ใช้ตั้ง และ drift",
    parametersJsonSchema: { type: "object", properties: {} },
  },
  {
    name: "get_risk_metrics",
    description:
      "ตัวชี้วัดความเสี่ยงของพอร์ตตามสัดส่วนที่ถืออยู่จากข้อมูลในอดีต: ผลตอบแทนต่อปี ความผันผวน Sharpe Sortino การลดลงสูงสุด VaR/CVaR 95% และที่มาของความเสี่ยงรายสินทรัพย์",
    parametersJsonSchema: {
      type: "object",
      properties: { frequency: frequencySchema, lookback_years: lookbackSchema },
    },
  },
  {
    name: "simulate_allocation_change",
    description:
      "What-if: เปลี่ยนสัดส่วนของกลุ่มสินทรัพย์หรือสินทรัพย์รายตัวที่ถืออยู่ (สินทรัพย์ที่ไม่ได้ระบุถูกปรับตามสัดส่วนเดิมให้รวมเป็น 100%) แล้วเทียบตัวชี้วัดความเสี่ยงก่อน/หลัง",
    parametersJsonSchema: {
      type: "object",
      properties: {
        changes: {
          type: "array",
          description: "รายการที่ต้องการกำหนดสัดส่วนใหม่ ระบุ asset_class หรือ symbol อย่างใดอย่างหนึ่งต่อรายการ",
          items: {
            type: "object",
            properties: {
              asset_class: {
                type: "string",
                enum: [...GROUPABLE_CLASSES],
                description: "th_equity=หุ้นไทย us_equity=หุ้นสหรัฐ bond=ตราสารหนี้ gold=ทองคำ crypto=คริปโต cash=เงินสด",
              },
              symbol: { type: "string", description: "ชื่อย่อสินทรัพย์ที่ถืออยู่ เช่น PTT หรือ BTC" },
              weight_percent: { type: "number", description: "สัดส่วนใหม่เป็น % ของทั้งพอร์ต (0–100)" },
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
      "หาสัดส่วนแบบจำลองด้วย Optimizer จากสินทรัพย์ที่ถืออยู่ เทียบกับสัดส่วนปัจจุบัน (ผลเป็นแบบจำลองจากข้อมูลในอดีต)",
    parametersJsonSchema: {
      type: "object",
      properties: {
        objective: {
          type: "string",
          enum: ["max_sharpe", "min_volatility", "efficient_risk", "efficient_return", "hrp"],
          description: "เป้าหมาย ค่าเริ่มต้น max_sharpe; efficient_risk/efficient_return ต้องมี target_percent",
        },
        target_percent: { type: "number", description: "ความผันผวน (efficient_risk) หรือผลตอบแทน (efficient_return) เป้าหมาย % ต่อปี" },
        lookback_years: lookbackSchema,
        max_weight_percent: { type: "number", description: "น้ำหนักสูงสุดต่อสินทรัพย์ (%) ไม่ใช้กับ hrp" },
        include_cash: { type: "boolean", description: "รวมเงินสดในการคำนวณ ค่าเริ่มต้น true" },
      },
    },
  },
  {
    name: "run_monte_carlo",
    description:
      "จำลองมูลค่าพอร์ตในอนาคตด้วย Monte Carlo ตามสัดส่วนที่ถืออยู่: ค่ากลาง ช่วง P5–P95 VaR/CVaR 95% และโอกาสขาดทุน เทียบเงินลงทุนรวม",
    parametersJsonSchema: {
      type: "object",
      properties: {
        horizon_years: { type: "integer", enum: [1, 3, 5, 10, 20], description: "ระยะเวลา (ปี) ค่าเริ่มต้น 1" },
        method: {
          type: "string",
          enum: ["gbm_correlated", "bootstrap"],
          description: "gbm_correlated (ค่าเริ่มต้น) หรือ bootstrap",
        },
        monthly_contribution: { type: "number", description: "เงินลงทุนเพิ่มต่อเดือน (บาท) ค่าเริ่มต้น 0" },
        lookback_years: lookbackSchema,
      },
    },
  },
  {
    name: "run_backtest",
    description:
      "ทดสอบย้อนหลังนโยบายการปรับพอร์ต (ซื้อแล้วถือ, ตามรอบเวลา, เมื่อเบี่ยงเกินกรอบ) พร้อมค่าธรรมเนียม จากข้อมูลในอดีต",
    parametersJsonSchema: {
      type: "object",
      properties: {
        weight_source: {
          type: "string",
          enum: ["target", "current"],
          description: "target = สัดส่วนเป้าหมายที่ผู้ใช้ตั้ง (ค่าเริ่มต้นถ้าตั้งไว้), current = สัดส่วนที่ถืออยู่",
        },
        policies: {
          type: "array",
          items: { type: "string", enum: [...POLICIES] },
          description: "นโยบายที่เปรียบเทียบ ค่าเริ่มต้น buy_and_hold, quarterly, yearly, threshold",
        },
        lookback_years: lookbackSchema,
        cost_percent: { type: "number", description: "ค่าธรรมเนียม % ของมูลค่าที่ซื้อขาย ค่าเริ่มต้น 0.15" },
        band_percent: { type: "number", description: "กรอบของนโยบาย threshold (จุด %) ค่าเริ่มต้นตามพอร์ต" },
      },
    },
  },
  {
    name: "explain_term",
    description: "คำอธิบายศัพท์การเงิน/การวิเคราะห์จาก glossary ของระบบ เช่น Sharpe, VaR, Drift, HRP",
    parametersJsonSchema: {
      type: "object",
      properties: { term: { type: "string", description: "คำศัพท์ที่ต้องการอธิบาย" } },
      required: ["term"],
    },
  },
];

// ---------- formatting helpers ----------

const pct = (v: number | string | null | undefined) => (v === null || v === undefined ? "ไม่มีข้อมูล" : formatPercent(v));
const signedPct = (v: number | string) => formatSignedChange(v, "percent").text;
const signedThb = (v: number | string) => formatSignedChange(v, "thb").text;
const ratio = (v: number | null) => (v === null ? "ไม่มีข้อมูล (ความผันผวนเป็น 0)" : formatRatio(v));
const thb = (v: number | string) => formatTHB(v);
const date = (iso: string) => formatDate(iso);

function symbols(assets: readonly OptimizeAsset[]) {
  const map = new Map(assets.map((a) => [a.id, a.id === CASH_KEY ? "เงินสด" : a.symbol]));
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

const ERR_NOTHING_HELD = "ยังไม่มีสินทรัพย์ที่มีราคาให้คำนวณ";
const fail = (error: string): ToolOutcome => ({ ok: false, error });
const done = (output: Record<string, unknown>): ToolOutcome => ({ ok: true, output });

function riskParams(args: { frequency?: RiskParams["frequency"]; lookback_years?: RiskParams["lookbackYears"] }): RiskParams {
  return { frequency: args.frequency ?? "weekly", lookbackYears: args.lookback_years ?? 5 };
}

function presentRisk(quant: QuantRiskOut, universe: Universe, valueThb: string, params: RiskParams) {
  const symbolOf = symbols(universe.assets);
  const m = quant.metrics;
  const unit = quant.frequency === "weekly" ? "สัปดาห์" : "วัน";
  const baht = (loss: number) => thb(new Decimal(valueThb).mul(loss).toDecimalPlaces(2).toString());
  return {
    data_as_of: date(quant.data_as_of),
    period: `${date(quant.start)} ถึง ${date(quant.data_as_of)} (${FREQUENCY_LABEL[quant.frequency]}, ย้อนหลัง ${params.lookbackYears} ปี)`,
    annual_return_cagr: pct(m.annual_return),
    volatility_annual: pct(m.volatility),
    sharpe: ratio(m.sharpe),
    sortino: ratio(m.sortino),
    max_drawdown: {
      depth: pct(m.max_drawdown.depth),
      peak: date(m.max_drawdown.peak),
      trough: date(m.max_drawdown.trough),
      recovery: m.max_drawdown.recovery ? date(m.max_drawdown.recovery) : "ยังไม่ฟื้นกลับถึงระดับเดิม",
    },
    [`var95_per_${quant.frequency === "weekly" ? "week" : "day"}`]: `${pct(m.var95)} (ประมาณ ${baht(m.var95)} ของมูลค่าพอร์ต ${thb(valueThb)}) ต่อ 1 ${unit}`,
    [`cvar95_per_${quant.frequency === "weekly" ? "week" : "day"}`]: `${pct(m.cvar95)} (ประมาณ ${baht(m.cvar95)}) ต่อ 1 ${unit}`,
    best_period: `${signedPct(m.best_period)} ต่อ 1 ${unit}`,
    worst_period: `${signedPct(m.worst_period)} ต่อ 1 ${unit}`,
    risk_contribution: Object.entries(quant.assets)
      .sort(([, a], [, b]) => b.share - a.share)
      .map(([id, a]) => ({
        symbol: symbolOf(id),
        weight: pct(a.weight),
        volatility_annual: pct(a.volatility),
        share_of_portfolio_risk: pct(a.share),
      })),
    ...dataNotes(universe, quant, symbolOf),
  };
}

function holdingValues(summary: PortfolioSummary): HoldingValue[] {
  return summary.holdings.map((h) => ({
    assetId: h.assetId,
    displaySymbol: h.assetClass === "cash" ? `เงินสด ${h.currency}` : h.displaySymbol,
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
          symbol: h.assetClass === "cash" ? `เงินสด ${h.currency}` : h.displaySymbol,
          name: h.name,
          asset_class: ASSET_CLASS_LABEL[h.allocationClass],
          value: h.valueThb === null ? "ยังไม่มีราคา" : thb(h.valueThb),
          weight: pct(h.weight),
          ...(h.unrealizedPct === null ? {} : { unrealized_pl_pct: signedPct(h.unrealizedPct) }),
        }));
      return done({
        data_as_of: s.dataAsOf ? date(s.dataAsOf) : "ยังไม่มีราคา",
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
      if (!args.success) return fail("พารามิเตอร์ไม่ถูกต้อง");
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
      if (!args.success) return fail("พารามิเตอร์ไม่ถูกต้อง: ต้องมี changes อย่างน้อย 1 รายการ และ weight_percent 0–100");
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
        x === null || y === null ? "ไม่มีข้อมูล" : formatSignedChange(new Decimal(formatRatio(y)).sub(formatRatio(x)).toNumber()).text;
      // Every row carries its change, so the answer never has to subtract.
      const row = (label: string, x: string, y: string, change: string) => ({ metric: label, before: x, after: y, change });
      return done({
        note: "สินทรัพย์ที่ไม่ได้ระบุถูกปรับตามสัดส่วนเดิมให้รวมเป็น 100% และถือสัดส่วนคงที่ตลอดช่วงข้อมูล",
        period: `${date(after.data.start)} ถึง ${date(after.data.data_as_of)} (${FREQUENCY_LABEL[after.data.frequency]}, ย้อนหลัง ${params.lookbackYears} ปี)`,
        data_as_of: date(after.data.data_as_of),
        comparison: [
          row("ผลตอบแทนต่อปี (CAGR)", pct(m0.annual_return), pct(m1.annual_return), pp(m0.annual_return, m1.annual_return)),
          row("ความผันผวนต่อปี", pct(m0.volatility), pct(m1.volatility), pp(m0.volatility, m1.volatility)),
          row("Sharpe ratio", ratio(m0.sharpe), ratio(m1.sharpe), diff(m0.sharpe, m1.sharpe)),
          row("Sortino ratio", ratio(m0.sortino), ratio(m1.sortino), diff(m0.sortino, m1.sortino)),
          row("การลดลงสูงสุด", pct(m0.max_drawdown.depth), pct(m1.max_drawdown.depth), pp(m0.max_drawdown.depth, m1.max_drawdown.depth)),
          row(`VaR 95% ต่อ 1 ${after.data.frequency === "weekly" ? "สัปดาห์" : "วัน"}`, pct(m0.var95), pct(m1.var95), pp(m0.var95, m1.var95)),
        ],
        weights_by_class: [...new Set([...b.keys(), ...a.keys()])].map((cls) => ({
          asset_class: ASSET_CLASS_LABEL[cls],
          before: pct((b.get(cls) ?? new Decimal(0)).toNumber()),
          after: pct((a.get(cls) ?? new Decimal(0)).toNumber()),
          change: pp((b.get(cls) ?? new Decimal(0)).toNumber(), (a.get(cls) ?? new Decimal(0)).toNumber()),
        })),
        weights_by_asset: changed.assets.map((x, i) => ({
          symbol: x.id === CASH_KEY ? "เงินสด" : x.symbol,
          before: pct(universe.assets[i]!.currentWeight),
          after: pct(x.currentWeight),
        })),
        ...dataNotes(universe, after.data, symbols(universe.assets)),
      });
    },

    async run_optimizer(raw) {
      const args = OptimizerArgs.safeParse(raw ?? {});
      if (!args.success) return fail("พารามิเตอร์ไม่ถูกต้อง");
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
      if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "พารามิเตอร์ไม่ถูกต้อง");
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
        note: "สัดส่วนแบบจำลองจากข้อมูลในอดีต ค่าคาดหวังคลาดเคลื่อนได้สูง ไม่ใช่คำแนะนำการลงทุน",
        objective: OBJECTIVE_LABEL[objective],
        data_as_of: date(q.data_as_of),
        period: `${date(q.start)} ถึง ${date(q.data_as_of)} (${FREQUENCY_LABEL[q.frequency]}, ย้อนหลัง ${parsed.data.lookbackYears} ปี)`,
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
      if (!args.success) return fail("พารามิเตอร์ไม่ถูกต้อง");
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
        note: "การจำลองจากลักษณะผลตอบแทนในอดีต ถือสัดส่วนปัจจุบันคงที่ ไม่ใช่การพยากรณ์",
        method: MC_METHOD_LABEL[q.method],
        paths: formatNumber(q.n_paths, 0),
        horizon_years: q.horizon_years,
        seed: String(q.seed),
        data_period: `${date(q.start)} ถึง ${date(q.data_as_of)}`,
        initial_value: thb(universe.totalValueThb),
        monthly_contribution: thb(monthly),
        total_contributions: thb(new Decimal(monthly).mul(12).mul(q.horizon_years).toDecimalPlaces(2).toString()),
        total_invested: money(s.invested),
        median_final_value: money(s.median),
        mean_final_value: money(s.mean),
        p5_final_value: money(s.p5),
        p95_final_value: money(s.p95),
        var95: `${money(s.var95)} (ผลขาดทุนเทียบเงินลงทุนรวมที่ 95% ของกรณีไม่แย่กว่านี้)`,
        cvar95: `${money(s.cvar95)} (ผลขาดทุนเฉลี่ยใน 5% ของกรณีที่แย่ที่สุด)`,
        probability_of_loss: pct(s.prob_loss),
        ...dataNotes(universe, q, symbols(universe.assets)),
      });
    },

    async run_backtest(raw) {
      const args = BacktestArgs.safeParse(raw ?? {});
      if (!args.success) return fail("พารามิเตอร์ไม่ถูกต้อง");
      const { ctx, universe } = await held();
      const split = hasTargets(ctx.targets.weights) ? splitTargets(universe.assets, ctx.targets.weights) : null;
      const source = args.data.weight_source ?? (split ? "target" : "current");
      if (source === "target" && !split) return fail("ยังไม่ได้ตั้งสัดส่วนเป้าหมาย หรือไม่มีสินทรัพย์ในกลุ่มที่ตั้งไว้ ลองใช้ weight_source = current");
      const weights = source === "target" ? split!.weights : currentWeights(universe.assets);
      if (!universe.assets.some((a) => a.id !== CASH_KEY && (weights[a.id] ?? 0) > 0)) {
        return fail("ต้องมีสินทรัพย์ที่มีความเสี่ยงอย่างน้อย 1 รายการในสัดส่วนที่ใช้");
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
      if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "พารามิเตอร์ไม่ถูกต้อง");
      const body = toBacktestRequest(universe.assets, weights, parsed.data, ctx.riskFreeRate);
      const quant = await backend.quant("/v1/backtest", body, QuantBacktestOut);
      if (!quant.ok) return fail(quant.message);
      const q = quant.data;
      const symbolOf = symbols(universe.assets);
      return done({
        note: "ผลจำลองจากข้อมูลในอดีต ไม่ได้รับประกันผลในอนาคต",
        weights_used: source === "target" ? "สัดส่วนเป้าหมายที่ผู้ใช้ตั้ง" : "สัดส่วนที่ถืออยู่ตอนนี้",
        data_as_of: date(q.data_as_of),
        period: `${date(q.start)} ถึง ${date(q.data_as_of)} (${FREQUENCY_LABEL[q.frequency]})`,
        initial_capital: thb(parsed.data.initialCapital),
        cost: `${formatNumber(parsed.data.costPercent)}% ของมูลค่าที่ซื้อขาย`,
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
      if (!args.success) return fail("ระบุคำศัพท์");
      const entry = lookupTerm(args.data.term);
      if (!entry) {
        return fail(`ไม่พบคำนี้ใน glossary คำที่มี: ${GLOSSARY.map((e) => e.term).join(", ")}`);
      }
      return done({ term: entry.term, definition: entry.definition });
    },
  };

  return {
    declarations: TOOL_DECLARATIONS,
    async run(name, args) {
      const handler = handlers[name];
      if (!handler) return fail(`ไม่มีเครื่องมือชื่อ ${name}`);
      try {
        return await handler(args);
      } catch (err) {
        console.error(`assistant tool ${name} failed`, err);
        return fail("ดึงข้อมูลไม่สำเร็จ กรุณาลองใหม่อีกครั้ง");
      }
    },
  };
}
