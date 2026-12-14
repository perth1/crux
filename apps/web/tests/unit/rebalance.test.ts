import Decimal from "decimal.js";
import { describe, expect, it } from "vitest";

import { computeDrift, planRebalance, type HoldingValue, type TargetWeights } from "@/lib/allocation/rebalance";
import { parseTargets, percentTotal, toPercentInput, type TargetFormValues } from "@/lib/allocation/schema";

let n = 0;
function h(assetClass: HoldingValue["assetClass"], valueThb: string | null, quantity = "1", symbol?: string): HoldingValue {
  n += 1;
  return {
    assetId: `a${n}`,
    displaySymbol: symbol ?? `S${n}`,
    name: `Asset ${n}`,
    assetClass,
    catalogClass: assetClass,
    isCash: assetClass === "cash",
    quantity,
    valueThb,
  };
}

const TARGETS: TargetWeights = { th_equity: "0.3", us_equity: "0.3", gold: "0.15", crypto: "0.05", cash: "0.2" };

/** Applies a plan and returns each class's weight afterwards. */
function weightsAfter(holdings: HoldingValue[], plan: ReturnType<typeof planRebalance>) {
  const total = new Decimal(plan.totalAfter);
  const byClass = new Map<string, Decimal>();
  for (const x of holdings) if (x.valueThb) byClass.set(x.assetClass, (byClass.get(x.assetClass) ?? new Decimal(0)).add(x.valueThb));
  for (const c of plan.classes) {
    const assetSum = c.assets.reduce((a, t) => a.add(t.tradeThb), new Decimal(0));
    const applied = c.unheld ? new Decimal(c.tradeThb) : assetSum;
    byClass.set(c.assetClass, (byClass.get(c.assetClass) ?? new Decimal(0)).add(applied));
  }
  return new Map([...byClass].map(([c, v]) => [c, v.div(total)]));
}

describe("computeDrift", () => {
  it("compares actual weights with targets and flags classes outside the band", () => {
    const rows = computeDrift(
      [h("th_equity", "40000"), h("us_equity", "30000"), h("gold", "10000"), h("cash", "20000")],
      { weights: TARGETS, band: "0.05" },
    );
    expect(rows.map((r) => r.assetClass)).toEqual(["th_equity", "us_equity", "gold", "crypto", "cash"]);
    const th = rows[0];
    expect(th.weight).toBe("0.4");
    expect(th.drift).toBe("0.1");
    expect(th.outOfBand).toBe(true);
    expect(rows[2].drift).toBe("-0.05"); // gold 10% vs 15%: exactly on the band edge is inside
    expect(rows[2].outOfBand).toBe(false);
    expect(rows[3]).toMatchObject({ assetClass: "crypto", weight: "0", drift: "-0.05", outOfBand: false });
  });

  it("ignores unpriced holdings and keeps held classes that have no target", () => {
    const rows = computeDrift([h("th_equity", "50000"), h("crypto", "50000"), h("us_equity", null)], {
      weights: { th_equity: "1" },
      band: "0.05",
    });
    expect(rows.map((r) => [r.assetClass, r.weight, r.target])).toEqual([
      ["th_equity", "0.5", "1"],
      ["crypto", "0.5", "0"],
    ]);
  });
});

describe("planRebalance — full", () => {
  it("brings every class to its target and nets to zero (Phase 3 acceptance)", () => {
    const holdings = [
      h("th_equity", "37800", "1000", "PTT"),
      h("th_equity", "12345.67", "300", "CPALL"),
      h("us_equity", "114802.35", "10", "AAPL"),
      h("gold", "80000.00000095", "0.94583", "GOLD"),
      h("crypto", "1234.56", "0.0003", "BTC"),
      h("cash", "14460.24", "14460.24", "CASH-THB"),
      h("cash", "67766.1", "1999", "CASH-USD"),
    ];
    const plan = planRebalance(holdings, TARGETS, "full");
    expect(plan.netTradeThb).toBe("0");
    expect(plan.totalAfter).toBe(plan.totalBefore);
    for (const [c, w] of weightsAfter(holdings, plan)) {
      expect(w.sub(TARGETS[c as keyof TargetWeights] ?? 0).abs().lt("0.0001"), `${c} ${w}`).toBe(true);
    }
    expect(new Decimal(plan.maxDeviation).lt("0.0001")).toBe(true);
  });

  // Amounts are rounded to satang, so the 0.01% bound needs a total of a few hundred baht or more
  // (worst case ≈ 0.03 THB of rounding per class); the random portfolios start at 1,000 THB.
  it("holds for many random portfolios", () => {
    let seed = 7;
    const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 200; i++) {
      const holdings = Array.from({ length: 1 + Math.floor(rand() * 8) }, () =>
        h(
          (["th_equity", "us_equity", "gold", "crypto", "cash"] as const)[Math.floor(rand() * 5)],
          new Decimal(rand()).mul(10 ** (3 + Math.floor(rand() * 5))).add(1000).toDecimalPlaces(4).toString(),
          new Decimal(rand()).mul(1000).add("0.001").toDecimalPlaces(6).toString(),
        ),
      );
      const plan = planRebalance(holdings, TARGETS, "full");
      expect(plan.netTradeThb).toBe("0");
      for (const [c, w] of weightsAfter(holdings, plan)) {
        expect(w.sub(TARGETS[c as keyof TargetWeights] ?? 0).abs().lt("0.0001"), `case ${i} ${c}`).toBe(true);
      }
    }
  });

  it("splits a class amount across its positions by value and converts to units", () => {
    const holdings = [h("th_equity", "60000", "1000", "PTT"), h("th_equity", "20000", "500", "KBANK"), h("cash", "20000")];
    const plan = planRebalance(holdings, { th_equity: "0.5", cash: "0.5" }, "full");
    const th = plan.classes.find((c) => c.assetClass === "th_equity")!;
    expect(th.tradeThb).toBe("-30000");
    expect(th.assets.map((a) => [a.displaySymbol, a.tradeThb, a.units])).toEqual([
      ["PTT", "-22500", "-375"],
      ["KBANK", "-7500", "-187.5"],
    ]);
    expect(plan.classes.find((c) => c.assetClass === "cash")!.assets[0].units).toBeNull();
  });

  it("marks a targeted class with no position as unheld and reduces untargeted classes to zero", () => {
    const plan = planRebalance([h("th_equity", "1000"), h("crypto", "1000")], { th_equity: "0.5", gold: "0.5" }, "full");
    const byClass = Object.fromEntries(plan.classes.map((c) => [c.assetClass, c]));
    expect(byClass.gold).toMatchObject({ tradeThb: "1000", unheld: true, assets: [] });
    expect(byClass.crypto.tradeThb).toBe("-1000");
    expect(byClass.th_equity.tradeThb).toBe("0");
  });
});

describe("planRebalance — contribution only", () => {
  it("never reduces a position and uses exactly the new money", () => {
    const holdings = [h("th_equity", "40000"), h("us_equity", "30000"), h("gold", "10000"), h("cash", "20000")];
    const plan = planRebalance(holdings, TARGETS, "contribution", "10000");
    expect(plan.netTradeThb).toBe("10000");
    expect(plan.totalAfter).toBe("110000");
    for (const c of plan.classes) expect(new Decimal(c.tradeThb).gte(0)).toBe(true);
    // th_equity is above target after the deposit, so it gets nothing.
    expect(plan.classes.find((c) => c.assetClass === "th_equity")!.tradeThb).toBe("0");
  });

  it("lands exactly on target when the money covers every gap", () => {
    const holdings = [h("th_equity", "20000"), h("us_equity", "30000"), h("cash", "10000")];
    const targets = { th_equity: "0.4", us_equity: "0.4", cash: "0.2" };
    const plan = planRebalance(holdings, targets, "contribution", "15000");
    expect(plan.classes.map((c) => [c.assetClass, c.tradeThb])).toEqual([
      ["th_equity", "10000"],
      ["us_equity", "0"],
      ["cash", "5000"],
    ]);
    expect(new Decimal(plan.maxDeviation).lt("0.0001")).toBe(true);
  });

  it("splits by target when the portfolio is already on target", () => {
    const plan = planRebalance([h("th_equity", "50000"), h("cash", "50000")], { th_equity: "0.5", cash: "0.5" }, "contribution", "1000");
    expect(plan.classes.map((c) => c.tradeThb)).toEqual(["500", "500"]);
  });

  it("treats a blank or negative amount as nothing to add", () => {
    const holdings = [h("th_equity", "50000"), h("cash", "10000")];
    for (const amount of ["", "-500"]) {
      const plan = planRebalance(holdings, { th_equity: "0.5", cash: "0.5" }, "contribution", amount);
      expect(plan.netTradeThb).toBe("0");
      expect(plan.classes.every((c) => c.tradeThb === "0")).toBe(true);
    }
  });
});

describe("target form", () => {
  const values = (over: Partial<TargetFormValues>): TargetFormValues => ({
    th_equity: "30",
    us_equity: "30",
    bond: "",
    gold: "15",
    crypto: "5",
    cash: "20",
    band: "5",
    ...over,
  });

  it("turns percents into ratios and drops zero classes", () => {
    const parsed = parseTargets(values({ crypto: "", cash: "25" }));
    expect(parsed).toEqual({
      ok: true,
      data: {
        weights: [
          { asset_class: "th_equity", weight: "0.3" },
          { asset_class: "us_equity", weight: "0.3" },
          { asset_class: "gold", weight: "0.15" },
          { asset_class: "cash", weight: "0.25" },
        ],
        band: "0.05",
      },
    });
  });

  it("keeps 0.01 percentage-point precision", () => {
    const parsed = parseTargets(values({ th_equity: "33.33", us_equity: "33.33", gold: "13.34", crypto: "0", cash: "20" }));
    expect(parsed.ok && parsed.data.weights.map((w) => w.weight)).toEqual(["0.3333", "0.3333", "0.1334", "0.2"]);
  });

  it("rejects totals other than 100, bad numbers and bands out of range", () => {
    expect(parseTargets(values({ cash: "19.99" }))).toEqual({
      ok: false,
      fieldErrors: { total: "Weights must add up to 100.00% (now 99.99%)" },
    });
    const bad = parseTargets(values({ gold: "1.234", crypto: "101", band: "0.1" }));
    expect(bad.ok).toBe(false);
    expect(!bad.ok && Object.keys(bad.fieldErrors).sort()).toEqual(["band", "crypto", "gold"]);
  });

  it("totals what has been typed and formats stored ratios", () => {
    expect(percentTotal({ th_equity: "30", us_equity: "x", cash: "12.5" }).toString()).toBe("42.5");
    expect(toPercentInput("0.0525")).toBe("5.25");
    expect(toPercentInput("0.3")).toBe("30");
    expect(toPercentInput(undefined)).toBe("");
  });
});
