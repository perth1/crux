import { describe, expect, it } from "vitest";

import { buildUniverse, L2_GAMMA, MAX_ASSETS, toQuantRequest } from "@/lib/optimize/request";
import { DEFAULT_PARAMS, OptimizeParams, quantErrorMessage, QuantOptimizeOut } from "@/lib/optimize/schema";
import type { HoldingView } from "@/lib/portfolio/summary";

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

const PTT = "11111111-1111-4111-8111-111111111111";
const VOO = "22222222-2222-4222-8222-222222222222";
const NEW = "33333333-3333-4333-8333-333333333333";

const holdings = [
  holding({ assetId: PTT, assetClass: "th_equity", valueThb: "37800.00" }),
  holding({ assetId: VOO, assetClass: "us_equity", allocationClass: "bond", valueThb: "114802.35" }),
  holding({ assetId: NEW, assetClass: "us_equity", valueThb: null }),
  holding({ assetId: "cash-thb", assetClass: "cash", valueThb: "14460.24" }),
  holding({ assetId: "cash-usd", assetClass: "cash", currency: "USD", valueThb: "67766.10" }),
];

describe("buildUniverse", () => {
  it("merges cash currencies, uses the allocation group and skips unpriced holdings", () => {
    const u = buildUniverse(holdings);
    expect(u.assets.map((a) => [a.id, a.assetClass])).toEqual([
      [VOO, "bond"],
      [PTT, "th_equity"],
      ["cash", "cash"],
    ]);
    expect(u.skipped).toEqual([{ symbol: NEW.toUpperCase(), reason: "no price yet" }]);
    const total = 37800 + 114802.35 + 14460.24 + 67766.1;
    expect(u.assets.find((a) => a.id === "cash")!.currentWeight).toBeCloseTo((14460.24 + 67766.1) / total, 8);
    expect(u.assets.reduce((s, a) => s + a.currentWeight, 0)).toBeCloseTo(1, 7);
  });

  it("never gives negative cash a weight", () => {
    const u = buildUniverse([
      holding({ assetId: PTT, assetClass: "th_equity", valueThb: "1000" }),
      holding({ assetId: "cash-thb", assetClass: "cash", valueThb: "-200" }),
    ]);
    expect(u.assets.map((a) => a.currentWeight)).toEqual([1, 0]);
  });

  it("keeps the largest holdings within the quant asset limit", () => {
    const many = Array.from({ length: 35 }, (_, i) =>
      holding({ assetId: `a${i}`, assetClass: "us_equity", valueThb: String(i + 1) }),
    );
    const u = buildUniverse([...many, holding({ assetId: "c", assetClass: "cash", valueThb: "5" })]);
    expect(u.assets).toHaveLength(MAX_ASSETS);
    expect(u.skipped).toHaveLength(6);
    expect(u.skipped.map((s) => s.symbol)).toContain("A0");
    expect(u.assets.some((a) => a.id === "a34")).toBe(true);
  });
});

describe("toQuantRequest", () => {
  const { assets } = buildUniverse(holdings);

  it("converts percent settings to ratios", () => {
    const body = toQuantRequest(
      assets,
      {
        ...DEFAULT_PARAMS,
        objective: "efficient_risk",
        target: "12.5",
        maxWeight: "40",
        diversify: true,
        classBounds: { bond: { min: "10", max: "" }, crypto: { min: "", max: "5" }, gold: { min: "5", max: "20" } },
      },
      0.02,
    );
    expect(body.target).toBe(0.125);
    expect(body.bounds).toEqual({ [VOO]: [0, 0.4], [PTT]: [0, 0.4] });
    // crypto is not held: its cap is moot; gold is not held but has a floor, which quant reports as infeasible.
    expect(body.class_bounds).toEqual({ bond: [0.1, 1], gold: [0.05, 0.2] });
    expect(body.l2_gamma).toBe(L2_GAMMA);
    expect(body.risk_free_rate).toBe(0.02);
  });

  it("drops cash entirely when it is not included", () => {
    const body = toQuantRequest(assets, { ...DEFAULT_PARAMS, includeCash: false }, 0.02);
    expect(body.assets.map((a) => a.asset_id)).toEqual([VOO, PTT]);
    expect(Object.keys(body.current_weights)).toEqual([VOO, PTT]);
    expect(body.target).toBeUndefined();
  });

  it("sends no bounds and no spreading for HRP", () => {
    const body = toQuantRequest(assets, { ...DEFAULT_PARAMS, objective: "hrp", diversify: true }, 0.02);
    expect(body.bounds).toEqual({});
    expect(body.class_bounds).toEqual({});
    expect(body.l2_gamma).toBe(0);
  });
});

describe("OptimizeParams", () => {
  it("requires a target for the efficient objectives", () => {
    expect(OptimizeParams.safeParse({ ...DEFAULT_PARAMS, objective: "efficient_return" }).success).toBe(false);
    expect(OptimizeParams.safeParse({ ...DEFAULT_PARAMS, objective: "efficient_return", target: "8" }).success).toBe(true);
  });

  it("rejects bad percents, inverted class bounds and bounds with HRP", () => {
    expect(OptimizeParams.safeParse({ ...DEFAULT_PARAMS, maxWeight: "120" }).success).toBe(false);
    expect(OptimizeParams.safeParse({ ...DEFAULT_PARAMS, maxWeight: "1.234" }).success).toBe(false);
    expect(
      OptimizeParams.safeParse({ ...DEFAULT_PARAMS, classBounds: { gold: { min: "30", max: "10" } } }).success,
    ).toBe(false);
    expect(OptimizeParams.safeParse({ ...DEFAULT_PARAMS, objective: "hrp", maxWeight: "20" }).success).toBe(false);
    expect(OptimizeParams.safeParse({ ...DEFAULT_PARAMS, lookbackYears: 7 }).success).toBe(false);
  });
});

describe("quant response", () => {
  it("parses a real response shape and maps error codes to Thai messages", () => {
    const ok = QuantOptimizeOut.safeParse({
      data_as_of: "2026-12-11",
      start: "2021-12-17",
      frequency: "weekly",
      observations: 261,
      weights: { [PTT]: 0.6, cash: 0.4 },
      performance: { exp_return: 0.08, volatility: 0.1, sharpe: 0.6 },
      frontier: [{ vol: 0.05, ret: 0.04 }],
      current: null,
      assets: { [PTT]: { exp_return: 0.1, volatility: 0.2 } },
      excluded: {},
      warnings: [],
    });
    expect(ok.success).toBe(true);
    expect(quantErrorMessage("INFEASIBLE_CONSTRAINTS")).toContain("constraints");
    expect(quantErrorMessage("SOMETHING_NEW")).toBe("Couldn't run the calculation. Please try again.");
    expect(quantErrorMessage(undefined)).toBe("Couldn't run the calculation. Please try again.");
  });
});
