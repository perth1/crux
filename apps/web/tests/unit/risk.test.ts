import { describe, expect, it } from "vitest";

import { buildUniverse } from "@/lib/optimize/request";
import type { OptimizeAsset } from "@/lib/optimize/schema";
import type { HoldingView } from "@/lib/portfolio/summary";
import { hasWeight, toMonteCarloRequest, toRiskRequest } from "@/lib/risk/request";
import {
  DEFAULT_MC_PARAMS,
  DEFAULT_RISK_PARAMS,
  MonteCarloParams,
  QuantMonteCarloOut,
  QuantRiskOut,
} from "@/lib/risk/schema";

const PTT = "11111111-1111-4111-8111-111111111111";
const VOO = "22222222-2222-4222-8222-222222222222";

const holding = (f: Partial<HoldingView> & Pick<HoldingView, "assetId" | "assetClass">): HoldingView => ({
  displaySymbol: f.assetId.toUpperCase(),
  name: f.assetId,
  allocationClass: f.assetClass,
  regrouped: false,
  currency: "THB",
  quantity: "1",
  averageCost: null,
  price: "1",
  priceDate: "2026-12-11",
  priceIsTrade: false,
  priceAgeDays: 0,
  valueThb: "0",
  weight: null,
  costThb: null,
  unrealizedThb: null,
  unrealizedPct: null,
  ...f,
});

const assets: OptimizeAsset[] = [
  { id: PTT, symbol: "PTT", name: "PTT", assetClass: "th_equity", currentWeight: 0.6 },
  { id: VOO, symbol: "VOO", name: "VOO", assetClass: "bond", currentWeight: 0 },
  { id: "cash", symbol: "Cash", name: "cash", assetClass: "cash", currentWeight: 0.4 },
];

describe("buildUniverse total", () => {
  it("is the exact sum of positive values the weights are fractions of", () => {
    const u = buildUniverse([
      holding({ assetId: PTT, assetClass: "th_equity", valueThb: "37800.10" }),
      holding({ assetId: VOO, assetClass: "us_equity", valueThb: "114802.35" }),
      holding({ assetId: "cash-thb", assetClass: "cash", valueThb: "0.20" }),
      holding({ assetId: "cash-usd", assetClass: "cash", valueThb: "0.10" }),
    ]);
    // 0.1 + 0.2 must not become 0.30000000000000004
    expect(u.totalValueThb).toBe("152602.75");
  });

  it("ignores a negative cash balance", () => {
    const u = buildUniverse([
      holding({ assetId: PTT, assetClass: "th_equity", valueThb: "1000" }),
      holding({ assetId: "cash-thb", assetClass: "cash", valueThb: "-200" }),
    ]);
    expect(u.totalValueThb).toBe("1000.00");
  });
});

describe("toRiskRequest", () => {
  it("lists every asset but weights only what is held", () => {
    const body = toRiskRequest(assets, { frequency: "daily", lookbackYears: 3 }, 0.02);
    expect(body).toEqual({
      assets: [
        { asset_id: PTT, asset_class: "th_equity" },
        { asset_id: VOO, asset_class: "bond" },
        { asset_id: "cash", asset_class: "cash" },
      ],
      weights: { [PTT]: 0.6, cash: 0.4 },
      lookback_years: 3,
      risk_free_rate: 0.02,
      frequency: "daily",
    });
  });

  it("knows when nothing is held", () => {
    expect(hasWeight(assets)).toBe(true);
    expect(hasWeight(assets.map((a) => ({ ...a, currentWeight: 0 })))).toBe(false);
  });
});

describe("toMonteCarloRequest", () => {
  it("passes baht amounts rounded to satang and leaves out an empty seed", () => {
    const body = toMonteCarloRequest(assets, "152602.75", { ...DEFAULT_MC_PARAMS, monthlyContribution: "5000.5" }, 0.02);
    expect(body).toMatchObject({
      initial_value: 152602.75,
      monthly_contribution: 5000.5,
      horizon_years: 1,
      n_paths: 10_000,
      method: "gbm_correlated",
      lookback_years: 5,
    });
    expect("seed" in body).toBe(false);
  });

  it("passes a seed to replay a run", () => {
    const body = toMonteCarloRequest(assets, "1000", { ...DEFAULT_MC_PARAMS, seed: "4294967295" }, 0);
    expect(body.seed).toBe(4_294_967_295);
    expect(body.monthly_contribution).toBe(0);
  });
});

describe("MonteCarloParams", () => {
  const ok = (p: Partial<MonteCarloParams>) => MonteCarloParams.safeParse({ ...DEFAULT_MC_PARAMS, ...p }).success;

  it("accepts the defaults and valid inputs", () => {
    expect(ok({})).toBe(true);
    expect(ok({ monthlyContribution: "1234.56", seed: "42", horizonYears: 20, nPaths: 1_000 })).toBe(true);
  });

  it("rejects what the quant service would", () => {
    expect(ok({ seed: "4294967296" })).toBe(false);
    expect(ok({ seed: "-1" })).toBe(false);
    expect(ok({ monthlyContribution: "1.234" })).toBe(false);
    expect(ok({ monthlyContribution: "99999999999" })).toBe(false);
    expect(ok({ horizonYears: 30 as never })).toBe(false);
    expect(ok({ nPaths: 50_000 as never })).toBe(false);
  });
});

describe("quant responses", () => {
  it("parses a /v1/risk reply", () => {
    const reply = {
      data_as_of: "2026-12-11",
      start: "2021-12-17",
      frequency: "weekly",
      observations: 260,
      weights: { [PTT]: 0.6, cash: 0.4 },
      excluded: {},
      warnings: [],
      metrics: {
        annual_return: 0.05,
        volatility: 0.12,
        sharpe: 0.25,
        sortino: null,
        max_drawdown: { depth: -0.2, peak: "2022-01-07", trough: "2022-06-17", recovery: null },
        var95: 0.03,
        cvar95: 0.045,
        best_period: 0.06,
        worst_period: -0.08,
      },
      assets: { [PTT]: { weight: 0.6, annual_return: 0.07, volatility: 0.2, marginal: 0.2, contribution: 0.12, share: 1 } },
      correlation: { ids: [PTT, VOO], matrix: [[1, 0.3], [0.3, null]] },
    };
    expect(QuantRiskOut.safeParse(reply).success).toBe(true);
    expect(DEFAULT_RISK_PARAMS).toEqual({ frequency: "weekly", lookbackYears: 5 });

    const garch = {
      omega: 2e-6,
      alpha: 0.08,
      beta: 0.9,
      persistence: 0.98,
      half_life_days: 34.3,
      long_run_vol: 0.16,
      current_vol: 0.21,
      sample_vol: 0.17,
      horizons: [1, 5, 21, 63, 126, 252].map((days) => ({ days, vol: 0.2 })),
      path: Array.from({ length: 252 }, () => 0.2),
      history: [{ date: "2026-12-11", vol: 0.21 }],
      observations: 1250,
    };
    expect(QuantRiskOut.safeParse({ ...reply, garch, garch_note: null }).success).toBe(true);
    expect(QuantRiskOut.safeParse({ ...reply, garch: null, garch_note: "GARCH forecast unavailable: x" }).success).toBe(true);
    expect(QuantRiskOut.safeParse({ ...reply, garch: { ...garch, path: Array(300).fill(0.2) } }).success).toBe(false);
  });

  it("parses a /v1/montecarlo reply", () => {
    const point = { step: 0, years: 0, invested: 1e6, p5: 1e6, p25: 1e6, p50: 1e6, p75: 1e6, p95: 1e6 };
    const reply = {
      data_as_of: "2026-12-11",
      start: "2021-12-17",
      frequency: "weekly",
      observations: 260,
      weights: { [PTT]: 1 },
      excluded: {},
      warnings: [],
      method: "bootstrap",
      seed: 7,
      n_paths: 1000,
      horizon_years: 1,
      periods_per_year: 52,
      fan: [point, { ...point, step: 52, years: 1 }],
      histogram: { edges: [9e5, 1e6, 1.1e6], counts: [400, 600] },
      stats: { invested: 1e6, mean: 1e6, median: 1e6, p5: 9e5, p95: 1.1e6, var95: 1e5, cvar95: 1.2e5, prob_loss: 0.4 },
    };
    expect(QuantMonteCarloOut.safeParse(reply).success).toBe(true);
    expect(QuantMonteCarloOut.safeParse({ ...reply, method: "magic" }).success).toBe(false);
  });
});
