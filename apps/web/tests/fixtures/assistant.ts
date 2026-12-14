import type { Targets } from "@/lib/allocation/rebalance";
import type { AssetClass } from "@/lib/assets/meta";
import type { AssistantBackend, PortfolioContext, QuantPath } from "@/lib/assistant/tools";
import type { HoldingView, PortfolioSummary } from "@/lib/portfolio/summary";

/**
 * A fixed portfolio for the assistant's unit tests and eval set: no database, no quant service.
 * The quant replies are computed from the weights sent (a simple correlated-asset model), so a
 * what-if gives different "after" figures, like the real service would.
 */

interface FixtureAsset {
  id: string;
  symbol: string;
  name: string;
  cls: AssetClass;
  value: string;
  ret: number;
  vol: number;
}

export const FIXTURE_ASSETS: FixtureAsset[] = [
  { id: "a-ptt", symbol: "PTT", name: "PTT Public Company Limited", cls: "th_equity", value: "32500.00", ret: 0.041, vol: 0.22 },
  { id: "a-cpall", symbol: "CPALL", name: "CP All Public Company Limited", cls: "th_equity", value: "120000.00", ret: 0.035, vol: 0.24 },
  { id: "a-aapl", symbol: "AAPL", name: "Apple Inc.", cls: "us_equity", value: "180000.00", ret: 0.182, vol: 0.28 },
  { id: "a-gold", symbol: "GOLD", name: "Gold spot (THB)", cls: "gold", value: "90000.00", ret: 0.094, vol: 0.14 },
  { id: "a-btc", symbol: "BTC", name: "Bitcoin", cls: "crypto", value: "60000.00", ret: 0.412, vol: 0.62 },
];
const CASH = { id: "a-cash-thb", value: "17500.00" };
export const FIXTURE_TOTAL = "500000.00";
const RFR = 0.02;
const CORR = 0.3;

function holding(a: FixtureAsset): HoldingView {
  return {
    assetId: a.id,
    displaySymbol: a.symbol,
    name: a.name,
    assetClass: a.cls,
    allocationClass: a.cls,
    regrouped: false,
    currency: a.cls === "us_equity" ? "USD" : "THB",
    quantity: "1",
    averageCost: "1",
    price: "1",
    priceDate: "2026-12-11",
    priceIsTrade: false,
    priceAgeDays: 3,
    valueThb: a.value,
    weight: String(Number(a.value) / Number(FIXTURE_TOTAL)),
    costThb: a.value,
    unrealizedThb: "0",
    unrealizedPct: "0.0525",
  };
}

export const FIXTURE_SUMMARY: PortfolioSummary = {
  holdings: [
    ...FIXTURE_ASSETS.map(holding),
    {
      ...holding({ id: CASH.id, symbol: "CASH-THB", name: "Cash (THB)", cls: "cash", value: CASH.value, ret: 0, vol: 0 }),
      quantity: CASH.value,
      averageCost: null,
      costThb: null,
      unrealizedThb: null,
      unrealizedPct: null,
      priceAgeDays: null,
    },
  ],
  allocation: [],
  valueThb: FIXTURE_TOTAL,
  netInvestedThb: "452000.00",
  totalReturnThb: "48000.00",
  totalReturnPct: "0.10619469",
  costThb: "457500.00",
  unrealizedThb: "24500.00",
  realizedThb: "15250.50",
  dividendsThb: "8249.50",
  dataAsOf: "2026-12-11",
  unpriced: [],
};

export const FIXTURE_TARGETS: Targets = {
  weights: { th_equity: "0.30", us_equity: "0.30", gold: "0.15", crypto: "0.05", cash: "0.20" },
  band: "0.05",
};

const stats = new Map(FIXTURE_ASSETS.map((a) => [a.id, a]));
const assetStats = (id: string) => (id === "cash" ? { ret: RFR, vol: 0 } : stats.get(id)!);

function riskOf(weights: Record<string, number>) {
  const ids = Object.keys(weights);
  const cov = (i: string, j: string) => {
    const a = assetStats(i);
    const b = assetStats(j);
    return (i === j ? 1 : CORR) * a.vol * b.vol;
  };
  const variance = ids.reduce((s, i) => s + ids.reduce((t, j) => t + weights[i]! * weights[j]! * cov(i, j), 0), 0);
  const vol = Math.sqrt(variance);
  const ret = ids.reduce((s, i) => s + weights[i]! * assetStats(i).ret, 0);
  const assets = Object.fromEntries(
    ids.map((i) => {
      const marginal = vol > 0 ? ids.reduce((t, j) => t + cov(i, j) * weights[j]!, 0) / vol : 0;
      const contribution = weights[i]! * marginal;
      return [
        i,
        {
          weight: weights[i]!,
          annual_return: assetStats(i).ret,
          volatility: assetStats(i).vol,
          marginal,
          contribution,
          share: vol > 0 ? contribution / vol : 0,
        },
      ];
    }),
  );
  return { vol, ret, assets, ids, cov };
}

const DATA = {
  data_as_of: "2026-12-11",
  start: "2021-12-10",
  frequency: "weekly" as const,
  observations: 261,
  excluded: {},
  warnings: [],
};

function quantReply(path: QuantPath, body: Record<string, unknown>): unknown {
  if (path === "/v1/risk") {
    const weights = body.weights as Record<string, number>;
    const r = riskOf(weights);
    const var95 = (1.645 * r.vol) / Math.sqrt(52);
    return {
      ...DATA,
      weights,
      metrics: {
        annual_return: r.ret,
        volatility: r.vol,
        sharpe: r.vol > 0 ? (r.ret - RFR) / r.vol : null,
        sortino: r.vol > 0 ? ((r.ret - RFR) / r.vol) * 1.4 : null,
        max_drawdown: { depth: -1.5 * r.vol, peak: "2022-01-07", trough: "2022-10-14", recovery: "2023-07-21" },
        var95,
        cvar95: var95 * 1.25,
        best_period: 2.2 * var95,
        worst_period: -2.6 * var95,
      },
      assets: r.assets,
      correlation: { ids: r.ids, matrix: r.ids.map((i) => r.ids.map((j) => (i === j ? 1 : CORR))) },
    };
  }
  if (path === "/v1/optimize") {
    const ids = (body.assets as { asset_id: string }[]).map((a) => a.asset_id);
    const objective = body.objective as string;
    const raw = Object.fromEntries(
      ids.map((id) => {
        const s = assetStats(id);
        const w = objective === "min_volatility" || objective === "hrp" ? (s.vol > 0 ? 1 / s.vol : 4) : Math.max(s.ret - RFR, 0.001) / Math.max(s.vol, 0.05) ** 2;
        return [id, w];
      }),
    );
    const sum = Object.values(raw).reduce((a, b) => a + b, 0);
    const weights = Object.fromEntries(Object.entries(raw).map(([id, w]) => [id, w / sum]));
    const perf = (w: Record<string, number>) => {
      const r = riskOf(w);
      return { exp_return: r.ret, volatility: r.vol, sharpe: r.vol > 0 ? (r.ret - RFR) / r.vol : null };
    };
    return {
      ...DATA,
      weights,
      performance: perf(weights),
      frontier: [],
      current: perf(body.current_weights as Record<string, number>),
      assets: Object.fromEntries(ids.map((id) => [id, { exp_return: assetStats(id).ret, volatility: assetStats(id).vol }])),
    };
  }
  if (path === "/v1/montecarlo") {
    const weights = body.weights as Record<string, number>;
    const r = riskOf(weights);
    const years = body.horizon_years as number;
    const invested = (body.initial_value as number) + (body.monthly_contribution as number) * 12 * years;
    const median = invested * (1 + r.ret) ** years;
    return {
      ...DATA,
      weights,
      method: body.method,
      seed: 424242,
      n_paths: body.n_paths,
      horizon_years: years,
      periods_per_year: 52,
      fan: [],
      histogram: { edges: [0, 1], counts: [1] },
      stats: {
        invested,
        mean: median * 1.04,
        median,
        p5: median * (1 - 1.645 * r.vol * Math.sqrt(years)),
        p95: median * (1 + 1.645 * r.vol * Math.sqrt(years)),
        var95: invested * 0.18 * Math.sqrt(years) * r.vol,
        cvar95: invested * 0.24 * Math.sqrt(years) * r.vol,
        prob_loss: Math.min(0.45, 0.6 * r.vol),
      },
    };
  }
  // /v1/backtest
  const weights = body.weights as Record<string, number>;
  const capital = body.initial_capital as number;
  const policies = body.policies as { kind: "none" | "calendar" | "threshold"; frequency?: string; band?: number }[];
  return {
    ...DATA,
    weights,
    initial_capital: capital,
    cost_bps: body.cost_bps,
    dates: ["2021-12-10", "2026-12-11"],
    policies: policies.map((p, i) => {
      const total = 0.62 + i * 0.035;
      return {
        key: `${p.kind}-${i}`,
        kind: p.kind,
        frequency: p.frequency ?? null,
        band: p.band ?? null,
        final_value: capital * (1 + total),
        total_return: total,
        cagr: (1 + total) ** (1 / 5) - 1,
        volatility: 0.168 - i * 0.004,
        sharpe: 0.58 + i * 0.03,
        sortino: 0.81 + i * 0.04,
        max_drawdown: { depth: -0.231 + i * 0.006, peak: "2022-01-07", trough: "2022-10-14", recovery: "2023-07-21" },
        rebalances: p.kind === "none" ? 0 : 4 + i * 3,
        turnover: p.kind === "none" ? 0 : 0.42 + i * 0.05,
        annual_turnover: p.kind === "none" ? 0 : 0.084 + i * 0.01,
        total_cost: p.kind === "none" ? capital * 0.0015 : capital * (0.0015 + i * 0.0004),
        final_weights: weights,
        values: [capital, capital * (1 + total)],
      };
    }),
  };
}

export interface FixtureCall {
  path: QuantPath;
  body: Record<string, unknown>;
}

/** The fixture backend; `calls` records every quant request for assertions. */
export function fixtureBackend(overrides: Partial<PortfolioContext> = {}) {
  const calls: FixtureCall[] = [];
  const backend: AssistantBackend = {
    async portfolio() {
      return { summary: FIXTURE_SUMMARY, targets: FIXTURE_TARGETS, riskFreeRate: RFR, ...overrides };
    },
    async quant(path, body, schema) {
      calls.push({ path, body: body as Record<string, unknown> });
      const parsed = schema.safeParse(quantReply(path, body as Record<string, unknown>));
      if (!parsed.success) throw new Error(`fixture ${path} does not match the schema: ${parsed.error.message}`);
      return { ok: true, data: parsed.data };
    },
  };
  return { backend, calls };
}
