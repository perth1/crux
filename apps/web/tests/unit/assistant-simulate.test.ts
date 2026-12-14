import { describe, expect, it } from "vitest";

import { lookupTerm } from "@/lib/assistant/glossary";
import { reweight } from "@/lib/assistant/simulate";
import type { OptimizeAsset } from "@/lib/optimize/schema";

const asset = (id: string, symbol: string, assetClass: OptimizeAsset["assetClass"], currentWeight: number): OptimizeAsset => ({
  id,
  symbol,
  name: symbol,
  assetClass,
  currentWeight,
});

const ASSETS = [
  asset("ptt", "PTT", "th_equity", 0.2),
  asset("cpall", "CPALL", "th_equity", 0.2),
  asset("aapl", "AAPL", "us_equity", 0.3),
  asset("btc", "BTC", "crypto", 0.2),
  asset("cash", "Cash", "cash", 0.1),
];

const weights = (r: ReturnType<typeof reweight>) => {
  if (!r.ok) throw new Error(r.message);
  return Object.fromEntries(r.assets.map((a) => [a.id, a.currentWeight]));
};
const sum = (w: Record<string, number>) => Object.values(w).reduce((a, b) => a + b, 0);

describe("reweight", () => {
  it("sets a class and scales the rest pro rata", () => {
    const w = weights(reweight(ASSETS, [{ assetClass: "crypto", weightPercent: 5 }]));
    expect(w.btc).toBeCloseTo(0.05, 8);
    // The other 80% becomes 95%: each grows by 95/80.
    expect(w.aapl).toBeCloseTo(0.3 * (0.95 / 0.8), 8);
    expect(w.cash).toBeCloseTo(0.1 * (0.95 / 0.8), 8);
    expect(sum(w)).toBeCloseTo(1, 8);
  });

  it("splits a class target across its holdings by current weight", () => {
    const w = weights(reweight(ASSETS, [{ assetClass: "th_equity", weightPercent: 60 }]));
    expect(w.ptt).toBeCloseTo(0.3, 8);
    expect(w.cpall).toBeCloseTo(0.3, 8);
    expect(sum(w)).toBeCloseTo(1, 8);
  });

  it("sets single holdings by symbol, case-insensitive, and cash by name", () => {
    const w = weights(
      reweight(ASSETS, [
        { symbol: "aapl", weightPercent: 10 },
        { symbol: "เงินสด", weightPercent: 30 },
      ]),
    );
    expect(w.aapl).toBeCloseTo(0.1, 8);
    expect(w.cash).toBeCloseTo(0.3, 8);
    expect(w.ptt! + w.cpall! + w.btc!).toBeCloseTo(0.6, 8);
  });

  it("can take a holding to zero", () => {
    const w = weights(reweight(ASSETS, [{ symbol: "BTC", weightPercent: 0 }]));
    expect(w.btc).toBe(0);
    expect(sum(w)).toBeCloseTo(1, 8);
  });

  it.each([
    [[{ symbol: "SCB", weightPercent: 10 }], "does not hold SCB"],
    [[{ assetClass: "gold" as const, weightPercent: 10 }], "does not hold Gold"],
    [[{ assetClass: "crypto" as const, weightPercent: 70 }, { symbol: "AAPL", weightPercent: 40 }], "more than 100%"],
    [[{ assetClass: "crypto" as const, weightPercent: 5 }, { symbol: "BTC", weightPercent: 5 }], "more than one change"],
    [[], "No weight change"],
  ])("refuses %j", (changes, message) => {
    const r = reweight(ASSETS, changes);
    expect(r.ok).toBe(false);
    expect(!r.ok && r.message).toContain(message);
  });

  it("refuses a total under 100% when nothing is left to take the rest", () => {
    const r = reweight(ASSETS.slice(0, 2), [{ assetClass: "th_equity", weightPercent: 50 }]);
    expect(r.ok).toBe(false);
  });
});

describe("lookupTerm", () => {
  it.each([
    ["Sharpe", "Sharpe ratio"],
    ["sharpe ratio คืออะไร", "Sharpe ratio"],
    ["VaR", "VaR (Value at Risk)"],
    ["max drawdown", "Maximum drawdown"],
    ["การลดลงสูงสุด", "Maximum drawdown"],
    ["ความผันผวน", "Volatility"],
    ["ค่าสหสัมพันธ์คืออะไร", "Correlation"],
    ["drift", "Drift"],
    ["การ backtest", "Backtest"],
    ["HRP", "HRP (Hierarchical Risk Parity)"],
  ])("%s → %s", (query, term) => {
    expect(lookupTerm(query)?.term).toBe(term);
  });

  it("returns null for unknown terms", () => {
    expect(lookupTerm("ดอกเบี้ยบ้าน")).toBeNull();
    expect(lookupTerm("  ")).toBeNull();
  });
});
