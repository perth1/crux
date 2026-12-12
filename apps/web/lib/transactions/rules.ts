import Decimal from "decimal.js";

import { CURRENCY_LABEL } from "@/lib/assets/meta";
import { formatDate, formatNumber, formatQuantity } from "@/lib/format";
import { computeHoldings, tradeDay, type CashShortfall, type EngineTxn, type Oversell } from "@/lib/portfolio/holdings";

import { tradedAtOf } from "./schema";

/**
 * Rules a change to the ledger must keep (checked on the server before any write):
 * - never sell more than is held at the trade date;
 * - never let a currency's cash go negative at the end of a day (buy and withdraw need the cash).
 * Only problems the change introduces count, so old data never blocks unrelated edits.
 */

export interface LedgerTxn extends EngineTxn {
  /** A dividend the system booked from the provider's ex-dates (database: is_auto). */
  isAuto: boolean;
}

/**
 * Automatic dividends as they would be after a change: the database rebuilds them from the shares
 * held the day before each ex-date. Each one is rescaled to the new share count (its net per
 * share is unchanged) or dropped when no shares were held. Dividends that a change would newly
 * create are left out: they only add cash, so the cash check stays on the safe side.
 */
export function projectAutoDividends<T extends LedgerTxn>(rows: readonly T[]): T[] {
  const trades = rows.filter((r) => !r.isAuto && (r.type === "buy" || r.type === "sell"));
  const out: T[] = [];
  for (const r of rows) {
    if (!(r.isAuto && r.type === "dividend")) {
      out.push(r);
      continue;
    }
    const exDay = tradeDay(r.tradedAt);
    const shares = trades
      .filter((t) => t.asset.id === r.asset.id && tradeDay(t.tradedAt) < exDay)
      .reduce((sum, t) => (t.type === "buy" ? sum.add(t.quantity) : sum.sub(t.quantity)), new Decimal(0));
    if (shares.lte(0)) continue;
    const held = new Decimal(r.quantity);
    if (shares.eq(held) || held.isZero()) {
      out.push(r);
      continue;
    }
    const amount = new Decimal(r.amount).mul(shares).div(held).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
    out.push({ ...r, quantity: shares.toString(), amount: amount.toString() });
  }
  return out;
}

/** A sell that would exceed the position held at its trade date, caused by this change. */
export function newOversell(before: readonly EngineTxn[], after: readonly EngineTxn[]): Oversell | null {
  const known = new Set(computeHoldings(before).oversells.map((o) => o.transactionId));
  return computeHoldings(after).oversells.find((o) => !known.has(o.transactionId)) ?? null;
}

/** Cash of one currency at the end of `date` (YYYY-MM-DD). */
function cashBalance(rows: readonly EngineTxn[], currency: "THB" | "USD", date: string): Decimal {
  let total = new Decimal(0);
  for (const p of computeHoldings(rows.filter((r) => tradeDay(r.tradedAt) <= date)).positions.values()) {
    if (p.assetClass === "cash" && p.currency === currency) total = total.add(p.quantity);
  }
  return total;
}

/** A day-end cash balance that this change pushes below zero, or further below where it was. */
export function newCashShortfall(before: readonly EngineTxn[], after: readonly EngineTxn[]): CashShortfall | null {
  return (
    computeHoldings(after).cashShortfalls.find((s) => s.balance.lt(cashBalance(before, s.currency, s.date))) ?? null
  );
}

export function oversellMessage(o: Oversell, symbol: string): string {
  return (
    `ขาย ${symbol} เกินจำนวนที่ถืออยู่ ณ วันที่ ${formatDate(o.tradedAt)} ` +
    `(ถืออยู่ ${formatQuantity(o.held.toString())})`
  );
}

export function cashShortfallMessage(s: CashShortfall): string {
  const unit = CURRENCY_LABEL[s.currency];
  return (
    `เงินสด${unit}ในพอร์ตไม่พอ ณ วันที่ ${formatDate(tradedAtOf(s.date))}: ` +
    `ขาดอีก ${formatNumber(s.balance.abs().toString())} ${unit} กรุณาบันทึกฝากเงิน${unit}ก่อน`
  );
}

/**
 * Cash per currency at the end of `date` (YYYY-MM-DD), as the form shows it before a buy or a
 * withdrawal. `exclude` leaves out the row being edited.
 */
export function cashOn(rows: readonly LedgerTxn[], date: string, exclude?: string): Record<"THB" | "USD", string> {
  const upTo = rows.filter((r) => r.id !== exclude && tradeDay(r.tradedAt) <= date);
  const totals = { THB: new Decimal(0), USD: new Decimal(0) };
  for (const p of computeHoldings(projectAutoDividends(upTo)).positions.values()) {
    if (p.assetClass === "cash") totals[p.currency] = totals[p.currency].add(p.quantity);
  }
  return { THB: totals.THB.toString(), USD: totals.USD.toString() };
}
