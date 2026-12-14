import Decimal from "decimal.js";

import { CURRENCY_LABEL, type AssetClass } from "@/lib/assets/meta";
import { formatDate, formatNumber, formatQuantity } from "@/lib/format";
import { GOLD_UNIT_LABEL, ozToBahtGold } from "@/lib/portfolio/gold";
import {
  byTradeOrder,
  computeHoldings,
  tradeDay,
  unitsOf,
  type CashShortfall,
  type EngineTxn,
  type Oversell,
} from "@/lib/portfolio/holdings";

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
      .reduce((sum, t) => (t.type === "buy" ? sum.add(unitsOf(t)) : sum.sub(unitsOf(t))), new Decimal(0));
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

/** Stored precision of quantities (numeric(28, 10)). */
const QTY_PLACES = 10;

/**
 * The held amount is never rounded up: "held 23.6519" next to a typed 23.6518596 reads as if the
 * sale fits. Stocks show every stored decimal; gold shows baht-weight (the form's unit) rounded
 * down, with the stored ounces.
 */
export function oversellMessage(o: Oversell, symbol: string, assetClass?: AssetClass): string {
  const exact = (d: Decimal) => formatQuantity(d.toDecimalPlaces(QTY_PLACES, Decimal.ROUND_DOWN).toFixed(), QTY_PLACES);
  const excess = o.sold.sub(o.held);
  const held =
    assetClass === "gold"
      ? `${formatQuantity(ozToBahtGold(o.held).toDecimalPlaces(4, Decimal.ROUND_DOWN).toFixed())} ${GOLD_UNIT_LABEL.baht} ` +
        `(${exact(o.held)} ${GOLD_UNIT_LABEL.oz})`
      : exact(o.held);
  return (
    `Sells more ${symbol} than held on ${formatDate(o.tradedAt)} ` +
    `(held ${held}, over by ${assetClass === "gold" ? `${exact(excess)} ${GOLD_UNIT_LABEL.oz}` : exact(excess)})`
  );
}

/** Gold sells within this many troy ounces of the position (about 0.001 baht of value) close it. */
export const GOLD_CLOSE_TOLERANCE_OZ = new Decimal("1e-8");

/**
 * Baht-weight is converted to ounces and rounded per transaction, so selling "1 baht-weight" after
 * buying 0.25 + 0.75 can land 1e-10 oz over (blocked) or under (leaves dust forever) the position.
 * A gold sell that close to what is held at that moment sells exactly what is held.
 */
export function closeGoldPosition(rows: readonly LedgerTxn[], sell: LedgerTxn): string {
  if (sell.type !== "sell" || sell.asset.assetClass !== "gold") return sell.quantity;
  const before = projectAutoDividends(rows.filter((r) => r.id !== sell.id && byTradeOrder(r, sell) < 0));
  const held = computeHoldings(before).positions.get(sell.asset.id)?.quantity ?? new Decimal(0);
  const qty = new Decimal(sell.quantity);
  return held.gt(0) && qty.sub(held).abs().lte(GOLD_CLOSE_TOLERANCE_OZ) ? held.toFixed() : sell.quantity;
}

export function cashShortfallMessage(s: CashShortfall): string {
  const unit = CURRENCY_LABEL[s.currency];
  return (
    `Not enough ${unit} cash in the portfolio on ${formatDate(tradedAtOf(s.date))}: ` +
    `short by ${formatNumber(s.balance.abs().toString())} ${unit}. Record a ${unit} deposit first.`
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
