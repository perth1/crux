import { describe, expect, it } from "vitest";

import { computeHoldings, type EngineAsset, type EngineTxn, type TxnType } from "@/lib/portfolio/holdings";
import { summarize, type ValuedRow } from "@/lib/portfolio/summary";

const CASH_THB: EngineAsset = { id: "cash-thb", assetClass: "cash", currency: "THB" };
const CASH_USD: EngineAsset = { id: "cash-usd", assetClass: "cash", currency: "USD" };
const PTT: EngineAsset = { id: "ptt", assetClass: "th_equity", currency: "THB" };
const AAPL: EngineAsset = { id: "aapl", assetClass: "us_equity", currency: "USD" };

let seq = 0;
const txn = (type: TxnType, asset: EngineAsset, f: Partial<EngineTxn> = {}): EngineTxn => {
  seq += 1;
  return {
    id: `t${seq}`,
    type,
    asset,
    quantity: "0",
    price: "0",
    fee: "0",
    amount: "0",
    fxRateToThb: "1",
    tradedAt: `2026-12-0${Math.min(seq, 9)}T12:00:00+07:00`,
    createdAt: `2026-12-12T00:00:${String(seq).padStart(2, "0")}Z`,
    ...f,
  };
};

const row = (asset: EngineAsset, f: Partial<ValuedRow>): ValuedRow => ({
  assetId: asset.id,
  providerSymbol: asset.id.toUpperCase(),
  displaySymbol: asset.id.toUpperCase(),
  name: asset.id,
  assetClass: asset.assetClass,
  currency: asset.currency,
  quantity: "0",
  price: "1",
  priceDate: null,
  priceIsTrade: false,
  fxRate: "1",
  marketValueThb: "0",
  ...f,
});

// Acceptance cases 1 and 2 in one portfolio, valued as v_holdings_valued would return them.
const engine = computeHoldings(
  [
    txn("deposit", CASH_THB, { quantity: "50000" }),
    txn("buy", PTT, { quantity: "1000", price: "35.50", fee: "39.76" }),
    txn("deposit", CASH_USD, { quantity: "5000", fxRateToThb: "34.00" }),
    txn("buy", AAPL, { quantity: "10", price: "300", fee: "1", fxRateToThb: "34.00" }),
  ],
  [CASH_THB, CASH_USD],
);
const rows: ValuedRow[] = [
  row(PTT, { quantity: "1000", price: "37.80", priceDate: "2026-12-11", marketValueThb: "37800.00" }),
  row(AAPL, { quantity: "10", price: "338.65", priceDate: "2026-12-04", fxRate: "33.90", marketValueThb: "114802.35" }),
  row(CASH_THB, { quantity: "14460.24", marketValueThb: "14460.24" }),
  row(CASH_USD, { quantity: "1999", fxRate: "33.90", marketValueThb: "67766.10" }),
];

describe("summarize", () => {
  const s = summarize(rows, engine, "2026-12-12");

  it("totals the THB value and the return over net deposits", () => {
    expect(s.valueThb).toBe("234828.69"); // 52,260.24 + 182,568.45
    expect(s.netInvestedThb).toBe("220000"); // 50,000 + 5,000 × 34
    expect(s.totalReturnThb).toBe("14828.69");
    expect(Number(s.totalReturnPct)).toBeCloseTo(14828.69 / 220000, 12);
  });

  it("unrealized P/L per holding against THB cost", () => {
    const aapl = s.holdings.find((h) => h.assetId === "aapl")!;
    expect(aapl.costThb).toBe("102034");
    expect(aapl.unrealizedThb).toBe("12768.35");
    expect(aapl.averageCost).toBe("300.1");
    const ptt = s.holdings.find((h) => h.assetId === "ptt")!;
    expect(ptt.unrealizedThb).toBe("2260.24");
    expect(s.unrealizedThb).toBe("15028.59");
    expect(s.costThb).toBe("137573.76");
  });

  it("cash has no cost, P/L or price age", () => {
    const cash = s.holdings.find((h) => h.assetId === "cash-usd")!;
    expect([cash.averageCost, cash.costThb, cash.unrealizedThb, cash.priceAgeDays]).toEqual([null, null, null, null]);
  });

  it("orders holdings by value and allocation by the fixed class order", () => {
    expect(s.holdings.map((h) => h.assetId)).toEqual(["aapl", "cash-usd", "ptt", "cash-thb"]);
    expect(s.allocation.map((a) => a.assetClass)).toEqual(["th_equity", "us_equity", "cash"]);
    expect(s.allocation.find((a) => a.assetClass === "cash")!.valueThb).toBe("82226.34");
    const sum = s.allocation.reduce((acc, a) => acc + Number(a.weight), 0);
    expect(sum).toBeCloseTo(1, 12);
  });

  it("data as of the newest close; price age in days", () => {
    expect(s.dataAsOf).toBe("2026-12-11");
    expect(s.holdings.find((h) => h.assetId === "aapl")!.priceAgeDays).toBe(8);
  });

  it("lists holdings that cannot be valued yet", () => {
    const unpriced = summarize([...rows, row({ id: "pltr", assetClass: "us_equity", currency: "USD" }, { quantity: "1", fxRate: null, marketValueThb: null })], engine, "2026-12-12");
    expect(unpriced.unpriced).toEqual(["PLTR"]);
    expect(unpriced.valueThb).toBe("234828.69");
  });
});

describe("allocation groups chosen by the user", () => {
  it("regroups a holding for allocation but keeps its catalog class", () => {
    const s = summarize(rows, engine, "2026-12-12", new Map([["aapl", "bond"]]));
    const aapl = s.holdings.find((h) => h.assetId === "aapl")!;
    expect(aapl).toMatchObject({ assetClass: "us_equity", allocationClass: "bond", regrouped: true });
    expect(s.allocation.map((a) => [a.assetClass, a.valueThb])).toEqual([
      ["th_equity", "37800"],
      ["bond", "114802.35"],
      ["cash", "82226.34"],
    ]);
  });

  it("never regroups cash balances", () => {
    const s = summarize(rows, engine, "2026-12-12", new Map([["cash-usd", "us_equity"]]));
    const usd = s.holdings.find((h) => h.assetId === "cash-usd")!;
    expect(usd).toMatchObject({ allocationClass: "cash", regrouped: false });
  });
});
