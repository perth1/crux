import { describe, expect, it } from "vitest";

import type { EngineAsset } from "@/lib/portfolio/holdings";
import {
  cashOn,
  cashShortfallMessage,
  newCashShortfall,
  newOversell,
  projectAutoDividends,
  type LedgerTxn,
} from "@/lib/transactions/rules";

const CASH_THB: EngineAsset = { id: "cash-thb", assetClass: "cash", currency: "THB" };
const CASH_USD: EngineAsset = { id: "cash-usd", assetClass: "cash", currency: "USD" };
const PTT: EngineAsset = { id: "ptt", assetClass: "th_equity", currency: "THB" };
const AAPL: EngineAsset = { id: "aapl", assetClass: "us_equity", currency: "USD" };

let seq = 0;
const at = (date: string) => `${date}T12:00:00+07:00`;
function txn(over: Partial<LedgerTxn> & Pick<LedgerTxn, "type" | "asset">, date: string): LedgerTxn {
  seq += 1;
  return {
    id: `t${seq}`,
    quantity: "0",
    price: "0",
    fee: "0",
    amount: "0",
    fxRateToThb: "1",
    tradedAt: at(date),
    createdAt: `2026-12-12T00:00:${String(seq).padStart(2, "0")}Z`,
    isAuto: false,
    ...over,
  };
}
const deposit = (amount: string, date: string, asset = CASH_THB) => txn({ type: "deposit", asset, quantity: amount, price: "1" }, date);
const withdraw = (amount: string, date: string) => txn({ type: "withdraw", asset: CASH_THB, quantity: amount, price: "1" }, date);
const buy = (q: string, p: string, date: string, asset = PTT, fee = "0") => txn({ type: "buy", asset, quantity: q, price: p, fee }, date);
const sell = (q: string, p: string, date: string) => txn({ type: "sell", asset: PTT, quantity: q, price: p }, date);
const autoDividend = (shares: string, net: string, date: string) =>
  txn({ type: "dividend", asset: PTT, quantity: shares, price: "1.40", amount: net, isAuto: true }, date);

describe("cash check", () => {
  it("blocks a buy with no cash in the portfolio", () => {
    const s = newCashShortfall([], [buy("100", "35", "2026-12-01")]);
    expect(s?.currency).toBe("THB");
    expect(s?.balance.toString()).toBe("-3500");
    expect(cashShortfallMessage(s!)).toBe(
      "เงินสดบาทในพอร์ตไม่พอ ณ วันที่ 1 ธ.ค. 2569: ขาดอีก 3,500.00 บาท กรุณาบันทึกฝากเงินบาทก่อน",
    );
  });

  it("allows a buy funded by a deposit on the same day, whatever order they were entered", () => {
    const before = [buy("100", "35", "2026-12-01")]; // entered first
    expect(newCashShortfall([], [...before, deposit("5000", "2026-12-01")])).toBeNull();
  });

  it("ignores an overshoot below half a cent (exact quantity x price), not a real one", () => {
    const d = deposit("236.13", "2026-03-25", CASH_USD);
    // 14.0760059 x 16.7753552874 = 236.13000000003859566
    expect(newCashShortfall([d], [d, buy("14.0760059", "16.7753552874", "2026-03-25", AAPL)])).toBeNull();
    expect(newCashShortfall([d], [d, buy("1", "236.14", "2026-03-25", AAPL)])?.balance.toString()).toBe("-0.01");
  });

  it("counts the fee", () => {
    const d = deposit("3500", "2026-12-01");
    expect(newCashShortfall([d], [d, buy("100", "35", "2026-12-02")])).toBeNull();
    expect(newCashShortfall([d], [d, buy("100", "35", "2026-12-02", PTT, "1")])?.balance.toString()).toBe("-1");
  });

  it("checks each currency on its own: baht cash does not pay for a US stock", () => {
    const d = deposit("100000", "2026-12-01");
    const s = newCashShortfall([d], [d, buy("1", "300", "2026-12-02", AAPL)]);
    expect(s?.currency).toBe("USD");
    const usd = deposit("500", "2026-12-01", CASH_USD);
    expect(newCashShortfall([d, usd], [d, usd, buy("1", "300", "2026-12-02", AAPL)])).toBeNull();
  });

  it("blocks a withdrawal larger than the cash", () => {
    const d = deposit("1000", "2026-12-01");
    expect(newCashShortfall([d], [d, withdraw("1000", "2026-12-02")])).toBeNull();
    expect(newCashShortfall([d], [d, withdraw("1000.01", "2026-12-02")])?.balance.toString()).toBe("-0.01");
  });

  it("blocks deleting or shrinking a deposit that later buys depend on", () => {
    const d = deposit("5000", "2026-12-01");
    const b = buy("100", "35", "2026-12-02");
    expect(newCashShortfall([d, b], [b])).not.toBeNull();
    expect(newCashShortfall([d, b], [{ ...d, quantity: "3000" }, b])).not.toBeNull();
  });

  it("blocks a backdated buy that empties cash a later buy needed", () => {
    const d = deposit("5000", "2026-12-01");
    const later = buy("100", "35", "2026-12-10");
    expect(newCashShortfall([d, later], [d, later, buy("50", "35", "2026-12-05")])).not.toBeNull();
  });

  it("does not block unrelated edits in a portfolio whose old data is already negative", () => {
    const old = [deposit("1000", "2026-12-01"), buy("100", "35", "2026-12-02")]; // -2,500 since before the check
    expect(newCashShortfall(old, [...old, deposit("100", "2026-12-03")])).toBeNull();
    expect(newCashShortfall(old, [...old, buy("1", "35", "2026-12-03")])).not.toBeNull();
  });
});

describe("oversell", () => {
  it("still blocks selling more than held", () => {
    const rows = [deposit("10000", "2026-12-01"), buy("100", "35", "2026-12-02")];
    expect(newOversell(rows, [...rows, sell("101", "36", "2026-12-03")])?.held.toString()).toBe("100");
  });
});

describe("projected automatic dividends", () => {
  const d = deposit("50000", "2026-09-01");
  const b = buy("1000", "35", "2026-09-02");
  const div = autoDividend("1000", "1260", "2026-10-07");

  it("keeps a dividend whose entitlement is unchanged", () => {
    expect(projectAutoDividends([d, b, div])).toContainEqual(div);
  });

  it("rescales it to the shares held the day before the ex-date", () => {
    const rows = projectAutoDividends([d, b, div, sell("300", "36", "2026-10-01")]);
    const projected = rows.find((r) => r.id === div.id)!;
    expect(projected.quantity).toBe("700");
    expect(projected.amount).toBe("882");
  });

  it("ignores trades on or after the ex-date and drops it when nothing was held", () => {
    expect(projectAutoDividends([d, b, div, sell("1000", "36", "2026-10-07")]).find((r) => r.id === div.id)?.amount).toBe(
      "1260",
    );
    expect(projectAutoDividends([d, div]).some((r) => r.id === div.id)).toBe(false);
  });

  it("feeds the cash check: removing the buy behind a dividend that paid for a later buy is blocked", () => {
    // 1,000 left after the first buy; the dividend (1,260) pays for most of the second buy (2,000).
    const small = deposit("36000", "2026-09-01");
    const second = buy("57.1428", "35", "2026-10-08");
    const before = [small, b, div, second];
    expect(newCashShortfall(before, projectAutoDividends(before))).toBeNull();
    const withoutFirstBuy = projectAutoDividends([small, div, second]);
    expect(newCashShortfall(before, withoutFirstBuy)).toBeNull(); // 36,000 still covers 2,000
    const bigger = buy("1000", "35", "2026-10-08");
    expect(newCashShortfall([small, b, div], projectAutoDividends([small, b, div, bigger]))).not.toBeNull();
  });
});

describe("cash on a date", () => {
  it("is the day-end balance per currency, without the row being edited", () => {
    const d = deposit("50000", "2026-12-01");
    const b = buy("1000", "35.50", "2026-12-02", PTT, "39.76");
    const usd = deposit("5000", "2026-12-01", CASH_USD);
    const later = deposit("1000", "2026-12-05");
    expect(cashOn([d, b, usd, later], "2026-12-02")).toEqual({ THB: "14460.24", USD: "5000" });
    expect(cashOn([d, b, usd, later], "2026-12-02", b.id)).toEqual({ THB: "50000", USD: "5000" });
    expect(cashOn([d, b, usd, later], "2026-12-05").THB).toBe("15460.24");
  });
});
