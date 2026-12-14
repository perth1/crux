import Decimal from "decimal.js";
import { describe, expect, it } from "vitest";

import {
  goldPriceToPerOz,
  goldQuantityToOz,
  OZ_PER_BAHT_GOLD,
  ozToBahtGold,
  perOzToPerBahtGold,
} from "@/lib/portfolio/gold";
import {
  averageCost,
  computeHoldings,
  marketValueThb,
  unitsOf,
  unrealizedThb,
  type EngineAsset,
  type EngineTxn,
  type TxnType,
} from "@/lib/portfolio/holdings";

const CASH_THB: EngineAsset = { id: "cash-thb", assetClass: "cash", currency: "THB" };
const CASH_USD: EngineAsset = { id: "cash-usd", assetClass: "cash", currency: "USD" };
const PTT: EngineAsset = { id: "ptt", assetClass: "th_equity", currency: "THB" };
const AAPL: EngineAsset = { id: "aapl", assetClass: "us_equity", currency: "USD" };
const GOLD: EngineAsset = { id: "gold", assetClass: "gold", currency: "THB" };

let seq = 0;
function txn(
  type: TxnType,
  asset: EngineAsset,
  date: string,
  fields: Partial<Pick<EngineTxn, "quantity" | "price" | "fee" | "amount" | "fxRateToThb">> = {},
): EngineTxn {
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
    tradedAt: `${date}T12:00:00+07:00`,
    createdAt: `2026-12-12T00:00:${String(seq).padStart(2, "0")}Z`,
    ...fields,
  };
}

const total = (values: (Decimal | null)[]) =>
  values.reduce<Decimal>((sum, v) => sum.add(v ?? 0), new Decimal(0));

describe("acceptance (PLAN.md §12 Phase 2): THB value matches the hand calculation", () => {
  it("case 1, Thai stock: 52,260.24 THB", () => {
    const r = computeHoldings([
      txn("deposit", CASH_THB, "2026-12-01", { quantity: "50000" }),
      txn("buy", PTT, "2026-12-02", { quantity: "1000", price: "35.50", fee: "39.76" }),
    ]);
    const ptt = r.positions.get("ptt")!;
    const cash = r.positions.get("cash-thb")!;
    expect(cash.quantity.toFixed(2)).toBe("14460.24");
    const value = total([
      marketValueThb(ptt, { price: "37.80", fxRate: 1 }),
      marketValueThb(cash, { price: 1, fxRate: 1 }),
    ]);
    expect(value.toFixed(2)).toBe("52260.24");
    expect(ptt.costThb.toFixed(2)).toBe("35539.76");
    expect(unrealizedThb(ptt, { price: "37.80", fxRate: 1 })!.toFixed(2)).toBe("2260.24");
  });

  it("case 2, US stock with FX: 182,568.45 THB", () => {
    const r = computeHoldings([
      txn("deposit", CASH_USD, "2026-12-01", { quantity: "5000", fxRateToThb: "34.00" }),
      txn("buy", AAPL, "2026-12-02", { quantity: "10", price: "300.00", fee: "1.00", fxRateToThb: "34.00" }),
    ]);
    const aapl = r.positions.get("aapl")!;
    const cash = r.positions.get("cash-usd")!;
    const quoteAapl = { price: "338.65", fxRate: "33.90" };
    expect(marketValueThb(aapl, quoteAapl)!.toFixed(2)).toBe("114802.35");
    expect(marketValueThb(cash, { price: 1, fxRate: "33.90" })!.toFixed(2)).toBe("67766.10");
    expect(
      total([marketValueThb(aapl, quoteAapl), marketValueThb(cash, { price: 1, fxRate: "33.90" })]).toFixed(2),
    ).toBe("182568.45");
    expect(aapl.costThb.toFixed(2)).toBe("102034.00");
    expect(r.netInvestedThb.toFixed(2)).toBe("170000.00");
  });

  it("case 3, gold in baht-weight: 140,357.05 THB", () => {
    const qty = goldQuantityToOz("2", "baht");
    const price = goldPriceToPerOz("40000", "baht");
    expect(qty.toString()).toBe("0.9459038372");
    expect(price.toString()).toBe("84575.1934337879");

    const r = computeHoldings([
      txn("deposit", CASH_THB, "2026-12-01", { quantity: "100000" }),
      txn("buy", GOLD, "2026-12-03", { quantity: qty.toString(), price: price.toString() }),
    ]);
    const gold = r.positions.get("gold")!;
    const cash = r.positions.get("cash-thb")!;
    // close: 3,753.40 USD/oz × 33.90 = 127,240.26 THB/oz
    const goldValue = marketValueThb(gold, { price: "127240.26", fxRate: 1 })!;
    expect(goldValue.toFixed(2)).toBe("120357.05");
    expect(total([goldValue, marketValueThb(cash, undefined)]).toFixed(2)).toBe("140357.05");
  });
});

describe("weighted average cost", () => {
  it("averages several buys and includes fees", () => {
    const r = computeHoldings([
      txn("buy", PTT, "2026-01-02", { quantity: "100", price: "30", fee: "10" }),
      txn("buy", PTT, "2026-02-02", { quantity: "300", price: "34", fee: "20" }),
    ]);
    const p = r.positions.get("ptt")!;
    expect(p.quantity.toString()).toBe("400");
    expect(p.costNative.toString()).toBe("13230"); // 3,010 + 10,220
    expect(averageCost(p)!.toString()).toBe("33.075");
  });

  it("a partial sell keeps the average and realizes the gain", () => {
    const r = computeHoldings([
      txn("buy", PTT, "2026-01-02", { quantity: "100", price: "30", fee: "10" }),
      txn("buy", PTT, "2026-02-02", { quantity: "300", price: "34", fee: "20" }),
      txn("sell", PTT, "2026-03-02", { quantity: "100", price: "40", fee: "15" }),
    ]);
    const p = r.positions.get("ptt")!;
    expect(p.quantity.toString()).toBe("300");
    expect(averageCost(p)!.toString()).toBe("33.075");
    // proceeds 4,000 − 15 = 3,985; cost out 100 × 33.075 = 3,307.50
    expect(r.realizedThb.toFixed(2)).toBe("677.50");
  });

  it("selling everything then buying again starts a fresh average", () => {
    const r = computeHoldings([
      txn("buy", PTT, "2026-01-02", { quantity: "100", price: "30" }),
      txn("sell", PTT, "2026-02-02", { quantity: "100", price: "35" }),
      txn("buy", PTT, "2026-03-02", { quantity: "50", price: "40" }),
    ]);
    const p = r.positions.get("ptt")!;
    expect(averageCost(p)!.toString()).toBe("40");
    expect(p.costThb.toString()).toBe("2000");
    expect(r.realizedThb.toString()).toBe("500");
  });

  it("USD stock: cost uses the FX of each buy, the gain the FX of the sale", () => {
    const r = computeHoldings([
      txn("buy", AAPL, "2026-01-05", { quantity: "10", price: "100", fxRateToThb: "34" }),
      txn("buy", AAPL, "2026-02-05", { quantity: "10", price: "110", fxRateToThb: "35" }),
      txn("sell", AAPL, "2026-03-05", { quantity: "10", price: "120", fxRateToThb: "33" }),
    ]);
    const p = r.positions.get("aapl")!;
    // cost THB 34,000 + 38,500 = 72,500; half sold → 36,250 out; proceeds 1,200 × 33 = 39,600
    expect(r.realizedThb.toString()).toBe("3350");
    expect(p.costThb.toString()).toBe("36250");
    expect(averageCost(p)!.toString()).toBe("105"); // USD
    expect(r.positions.get("cash:USD")!.quantity.toString()).toBe("-900"); // no deposit recorded
  });
});

describe("cash and events", () => {
  it("buy, sell, dividend and a standalone fee move cash like the database view", () => {
    const r = computeHoldings(
      [
        txn("deposit", CASH_THB, "2026-12-01", { quantity: "10000" }),
        txn("buy", PTT, "2026-12-02", { quantity: "200", price: "36", fee: "10" }),
        txn("sell", PTT, "2026-12-03", { quantity: "50", price: "38", fee: "5" }),
        txn("dividend", PTT, "2026-12-04", { amount: "120" }),
        txn("fee", CASH_THB, "2026-12-05", { quantity: "25" }),
      ],
      [CASH_THB],
    );
    expect(r.positions.get("cash-thb")!.quantity.toString()).toBe("4780");
    expect(r.positions.get("ptt")!.quantity.toString()).toBe("150");
    expect(r.dividendsThb.toString()).toBe("120");
    expect(r.netInvestedThb.toString()).toBe("10000"); // a fee is not a withdrawal
  });

  it("uses the catalog cash asset id even before any deposit", () => {
    const r = computeHoldings([txn("buy", PTT, "2026-12-02", { quantity: "1", price: "10" })], [CASH_THB]);
    expect(r.positions.get("cash-thb")!.quantity.toString()).toBe("-10");
  });

  it("orders by trade date, then by entry time on the same day", () => {
    const sell = txn("sell", PTT, "2026-12-02", { quantity: "10", price: "40" });
    const buy = txn("buy", PTT, "2026-12-01", { quantity: "10", price: "30" });
    expect(computeHoldings([sell, buy]).oversells).toEqual([]);

    const sameDayBuy = txn("buy", PTT, "2026-12-05", { quantity: "5", price: "30" });
    const sameDaySell = txn("sell", PTT, "2026-12-05", { quantity: "5", price: "31" });
    expect(computeHoldings([sameDaySell, sameDayBuy]).oversells).toEqual([]);
  });

  it("flags a sell larger than the position held at that time", () => {
    const r = computeHoldings([
      txn("buy", PTT, "2026-12-01", { quantity: "10", price: "30" }),
      txn("sell", PTT, "2026-12-02", { quantity: "15", price: "31" }),
    ]);
    expect(r.oversells).toHaveLength(1);
    expect(r.oversells[0]!.held.toString()).toBe("10");
    expect(r.oversells[0]!.sold.toString()).toBe("15");
  });

  it("unpriced assets have no value; THB cash needs no quote", () => {
    const r = computeHoldings([txn("deposit", CASH_THB, "2026-12-01", { quantity: "5" })]);
    expect(marketValueThb(r.positions.get("cash-thb")!, undefined)!.toString()).toBe("5");
    const p = computeHoldings([txn("buy", AAPL, "2026-12-01", { quantity: "1", price: "1" })]).positions.get("aapl")!;
    expect(marketValueThb(p, undefined)).toBeNull();
    expect(unrealizedThb(p, undefined)).toBeNull();
  });
});

describe("gold units", () => {
  it("1 baht-gold is 0.4729519186 troy oz", () => {
    expect(OZ_PER_BAHT_GOLD.toDecimalPlaces(10).toString()).toBe("0.4729519186");
  });

  it("round-trips quantity and price for display", () => {
    expect(ozToBahtGold(goldQuantityToOz("2", "baht")).toDecimalPlaces(6).toString()).toBe("2");
    expect(perOzToPerBahtGold(goldPriceToPerOz("40000", "baht")).toDecimalPlaces(4).toString()).toBe("40000");
    expect(goldQuantityToOz("1.5", "oz").toString()).toBe("1.5");
  });
});

describe("stock splits", () => {
  // Same numbers as supabase/tests/database/stock_splits.test.sql
  const NVDA: EngineAsset = {
    id: "nvda",
    assetClass: "us_equity",
    currency: "USD",
    splits: [{ exDate: "2026-06-10", numerator: 10, denominator: 1 }],
  };
  const MSFT: EngineAsset = {
    id: "msft",
    assetClass: "us_equity",
    currency: "USD",
    splits: [{ exDate: "2026-07-01", numerator: 1, denominator: 3 }],
  };

  it("converts trades before the ex-date to today's units, not those on or after it", () => {
    expect(unitsOf(txn("buy", NVDA, "2026-06-03", { quantity: "10" })).toString()).toBe("100");
    expect(unitsOf(txn("buy", NVDA, "2026-06-10", { quantity: "5" })).toString()).toBe("5");
    expect(unitsOf(txn("buy", MSFT, "2026-06-03", { quantity: "30" })).toString()).toBe("10");
    expect(unitsOf(txn("buy", PTT, "2026-06-03", { quantity: "7" })).toString()).toBe("7");
  });

  it("keeps cost and cash as entered while the share count follows the split", () => {
    const r = computeHoldings([
      txn("deposit", CASH_USD, "2026-06-01", { quantity: "30000", fxRateToThb: "34" }),
      txn("buy", NVDA, "2026-06-03", { quantity: "10", price: "1000", fxRateToThb: "34" }),
      txn("buy", NVDA, "2026-06-10", { quantity: "5", price: "110", fxRateToThb: "34" }),
      txn("buy", MSFT, "2026-06-03", { quantity: "30", price: "300", fxRateToThb: "34" }),
    ]);
    const nvda = r.positions.get("nvda")!;
    expect(nvda.quantity.toString()).toBe("105");
    expect(nvda.costNative.toString()).toBe("10550");
    expect(averageCost(nvda)!.toFixed(4)).toBe("100.4762"); // 10,550 / 105
    expect(r.positions.get("msft")!.quantity.toString()).toBe("10");
    expect(averageCost(r.positions.get("msft")!)!.toString()).toBe("900");
    expect(r.positions.get("cash-usd")!.quantity.toString()).toBe("10450"); // 30,000 − 10,000 − 550 − 9,000
  });

  it("checks a sale against the post-split position and realizes against the whole cost", () => {
    const buy = txn("buy", NVDA, "2026-06-03", { quantity: "10", price: "1000", fxRateToThb: "34" });
    const sell = txn("sell", NVDA, "2026-10-01", { quantity: "100", price: "120", fxRateToThb: "34" });
    const r = computeHoldings([
      txn("deposit", CASH_USD, "2026-06-01", { quantity: "10000", fxRateToThb: "34" }),
      buy,
      sell,
    ]);
    expect(r.oversells).toEqual([]);
    expect(r.positions.get("nvda")!.quantity.isZero()).toBe(true);
    // 100 × 120 = 12,000 USD for a 10,000 USD cost: 2,000 × 34
    expect(r.realizedThb.toString()).toBe("68000");
    const over = computeHoldings([buy, txn("sell", NVDA, "2026-10-01", { quantity: "101", price: "120" })]);
    expect(over.oversells[0]?.held.toString()).toBe("100");
    expect(over.oversells[0]?.sold.toString()).toBe("101");
  });

  it("rounds a reverse split like the database (10 decimals)", () => {
    const seven = txn("buy", MSFT, "2026-06-03", { quantity: "7" });
    expect(unitsOf(seven).toString()).toBe("2.3333333333");
  });
});
