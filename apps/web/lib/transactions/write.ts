import "server-only";

import { goldPriceToPerOz, goldQuantityToOz } from "@/lib/portfolio/gold";
import type { createClient } from "@/lib/supabase/server";

import type { AssetRef, TransactionRow } from "./data";
import {
  cashShortfallMessage,
  newCashShortfall,
  newOversell,
  oversellMessage,
  projectAutoDividends,
  type LedgerTxn,
} from "./rules";
import { isCashType, type TransactionInput } from "./schema";

/** Shared by the transaction form (actions.ts) and the CSV import (import.ts). */

type Supabase = Awaited<ReturnType<typeof createClient>>;

/** THB per USD on the trade date (or the last rate before it). */
export async function fxOn(supabase: Supabase, date: string): Promise<string | null> {
  const { data } = await supabase
    .from("fx_daily")
    .select("rate::text")
    .eq("pair", "USDTHB")
    .lte("date", date)
    .order("date", { ascending: false })
    .limit(1)
    .maybeSingle();
  return (data as { rate: string } | null)?.rate ?? null;
}

/** Quantity / price / fee / amount as stored, per transaction type (PLAN.md §5.2 migration notes). */
export function amountsOf(input: TransactionInput, asset: AssetRef) {
  const zero = "0";
  if (isCashType(input.type)) {
    return { quantity: input.amount!, price: "1", fee: zero, amount: zero };
  }
  if (asset.assetClass === "gold") {
    return {
      quantity: goldQuantityToOz(input.quantity!, input.unit).toString(),
      price: goldPriceToPerOz(input.price!, input.unit).toString(),
      fee: input.fee ?? zero,
      amount: zero,
    };
  }
  return { quantity: input.quantity!, price: input.price!, fee: input.fee ?? zero, amount: zero };
}

/** The first rule this change would break (see rules.ts), as a message; null when it is fine. */
export function ruleBroken(
  before: readonly TransactionRow[],
  afterRows: readonly LedgerTxn[],
  symbols: Map<string, string>,
): { field: "quantity" | "cash"; message: string } | null {
  const after = projectAutoDividends(afterRows);
  const oversell = newOversell(before, after);
  if (oversell) {
    const assetClass = after.find((t) => t.asset.id === oversell.assetId)?.asset.assetClass;
    return { field: "quantity", message: oversellMessage(oversell, symbols.get(oversell.assetId) ?? "", assetClass) };
  }
  const shortfall = newCashShortfall(before, after);
  if (shortfall) return { field: "cash", message: cashShortfallMessage(shortfall) };
  return null;
}

export const symbolsOf = (rows: readonly TransactionRow[], extra?: AssetRef) =>
  new Map([...rows.map((r) => [r.asset.id, r.asset.displaySymbol] as const), ...(extra ? [[extra.id, extra.displaySymbol] as const] : [])]);

/**
 * The generated types call numeric columns `number`, but amounts travel as decimal strings:
 * PostgREST hands JSON strings to Postgres, which parses them into numeric exactly. A JS number
 * would round-trip through a float (CLAUDE.md: no floats for money).
 */
export const numericString = (value: string) => value as unknown as number;

export function toDbRow(r: {
  asset_id: string;
  type: TransactionInput["type"];
  quantity: string;
  price: string;
  fee: string;
  amount: string;
  fx_rate_to_thb: string;
  traded_at: string;
  note: string | null;
}) {
  return {
    ...r,
    quantity: numericString(r.quantity),
    price: numericString(r.price),
    fee: numericString(r.fee),
    amount: numericString(r.amount),
    fx_rate_to_thb: numericString(r.fx_rate_to_thb),
  };
}

export const dateOf = (tradedAt: string) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok" }).format(new Date(tradedAt));
