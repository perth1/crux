import { describe, expect, it } from "vitest";

import { currentWeights, splitTargets, toBacktestRequest, toPolicies } from "@/lib/backtest/request";
import { BacktestParams, policyLabel, QuantBacktestOut } from "@/lib/backtest/schema";
import type { OptimizeAsset } from "@/lib/optimize/schema";

const PTT = "11111111-1111-4111-8111-111111111111";
const KBANK = "22222222-2222-4222-8222-222222222222";
const VOO = "33333333-3333-4333-8333-333333333333";

const assets: OptimizeAsset[] = [
  { id: PTT, symbol: "PTT", name: "PTT", assetClass: "th_equity", currentWeight: 0.3 },
  { id: KBANK, symbol: "KBANK", name: "KBANK", assetClass: "th_equity", currentWeight: 0.1 },
  { id: VOO, symbol: "VOO", name: "VOO", assetClass: "us_equity", currentWeight: 0.4 },
  { id: "cash", symbol: "Cash", name: "cash", assetClass: "cash", currentWeight: 0.2 },
];

const PARAMS: BacktestParams = {
  weightSource: "target",
  frequency: "weekly",
  lookbackYears: 5,
  initialCapital: "1000000.00",
  costPercent: "0.15",
  buyAndHold: true,
  calendars: ["yearly", "monthly"],
  threshold: true,
  band: "5",
};

describe("splitTargets", () => {
  it("splits a class target across its holdings by current value", () => {
    const s = splitTargets(assets, { th_equity: "0.6", us_equity: "0.3", cash: "0.1" });
    expect(s).not.toBeNull();
    // th_equity 60% split 3:1 between PTT and KBANK
    expect(s!.weights[PTT]).toBeCloseTo(0.45, 8);
    expect(s!.weights[KBANK]).toBeCloseTo(0.15, 8);
    expect(s!.weights[VOO]).toBeCloseTo(0.3, 8);
    expect(s!.weights.cash).toBeCloseTo(0.1, 8);
    expect(s!.dropped).toEqual([]);
  });

  it("drops classes nobody holds and scales the rest to 100%", () => {
    const s = splitTargets(assets, { th_equity: "0.4", gold: "0.2", us_equity: "0.4" });
    expect(s!.dropped).toEqual(["gold"]);
    expect(s!.weights[VOO]).toBeCloseTo(0.5, 8);
    expect(Object.values(s!.weights).reduce((a, b) => a + b, 0)).toBeCloseTo(1, 7);
    expect(s!.weights.cash).toBeUndefined(); // no cash target, no cash
  });

  it("is null without a usable target", () => {
    expect(splitTargets(assets, {})).toBeNull();
    expect(splitTargets(assets, { gold: "1" })).toBeNull();
  });
});

describe("toBacktestRequest", () => {
  it("sends only weighted assets, bps and policies in a fixed order", () => {
    const weights = splitTargets(assets, { th_equity: "0.5", us_equity: "0.5" })!.weights;
    const body = toBacktestRequest(assets, weights, PARAMS, 0.02);
    expect(body.assets.map((a) => a.asset_id)).toEqual([PTT, KBANK, VOO]);
    expect(body.cost_bps).toBe(15);
    expect(body.initial_capital).toBe(1_000_000);
    expect(body.policies).toEqual([
      { kind: "none" },
      { kind: "calendar", frequency: "monthly" },
      { kind: "calendar", frequency: "yearly" },
      { kind: "threshold", band: 0.05 },
    ]);
  });

  it("current weights skip what is not held", () => {
    expect(currentWeights([...assets, { ...assets[0]!, id: "x", currentWeight: 0 }])).not.toHaveProperty("x");
  });

  it("leaves out unchecked policies", () => {
    expect(toPolicies({ ...PARAMS, buyAndHold: false, calendars: [], threshold: true, band: "2.5" })).toEqual([
      { kind: "threshold", band: 0.025 },
    ]);
  });
});

describe("BacktestParams", () => {
  const ok = (p: Partial<BacktestParams>) => BacktestParams.safeParse({ ...PARAMS, ...p }).success;
  it("validates", () => {
    expect(ok({})).toBe(true);
    expect(ok({ buyAndHold: false, calendars: [], threshold: false })).toBe(false);
    expect(ok({ band: "0" })).toBe(false);
    expect(ok({ band: "abc", threshold: false })).toBe(true); // band is ignored when off
    expect(ok({ costPercent: "3" })).toBe(false);
    expect(ok({ initialCapital: "0" })).toBe(false);
    expect(ok({ initialCapital: "12.345" })).toBe(false);
  });
});

describe("policies", () => {
  it("labels", () => {
    expect(policyLabel({ kind: "none", frequency: null, band: null })).toBe("Buy and hold (no rebalancing)");
    expect(policyLabel({ kind: "calendar", frequency: "quarterly", band: null })).toBe("Rebalance quarterly");
    expect(policyLabel({ kind: "threshold", frequency: null, band: 0.05 })).toBe("When drift exceeds ±5.00 pts");
  });

  it("parses a /v1/backtest reply", () => {
    const policy = {
      key: "none",
      kind: "none",
      frequency: null,
      band: null,
      final_value: 1.2e6,
      total_return: 0.2,
      cagr: 0.037,
      volatility: 0.1,
      sharpe: 0.17,
      sortino: 0.25,
      max_drawdown: { depth: -0.15, peak: "2022-01-07", trough: "2022-10-14", recovery: "2023-06-02" },
      rebalances: 0,
      turnover: 0,
      annual_turnover: 0,
      total_cost: 1200,
      final_weights: { [PTT]: 1 },
      values: [1e6, 1.2e6],
    };
    const reply = {
      data_as_of: "2026-12-11",
      start: "2021-12-10",
      frequency: "weekly",
      observations: 1,
      weights: { [PTT]: 1 },
      excluded: {},
      warnings: [],
      initial_capital: 1e6,
      cost_bps: 15,
      dates: ["2021-12-10", "2026-12-11"],
      policies: [policy],
    };
    expect(QuantBacktestOut.safeParse(reply).success).toBe(true);
  });
});
