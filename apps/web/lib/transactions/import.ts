"use server";

import Decimal from "decimal.js";

import { ensureAsset } from "@/lib/assets/search";
import { getCurrentUser } from "@/lib/auth";
import { formatNumber } from "@/lib/format";
import { PortfolioId } from "@/lib/portfolios/schema";
import { fetchAllPages } from "@/lib/supabase/paginate";
import { createClient } from "@/lib/supabase/server";

import { classifyRecord, readTransactionsCsv, toFormValues, type CsvRecord } from "./csv";
import { ASSET_COLUMNS, listCashAssets, listTransactions, toAssetRef, type AssetRef } from "./data";
import type { ImportResult, ImportRow } from "./import-types";
import { refreshAfterWrite } from "./refresh";
import { closeGoldPosition, type LedgerTxn } from "./rules";
import { tradedAtOf, TransactionInput, transactionFieldErrors, TXN_TYPE_LABEL } from "./schema";
import { amountsOf, ruleBroken, toDbRow } from "./write";

/** Symbols not in the catalog are added (and their history backfilled) up to this many per file. */
const MAX_NEW_SYMBOLS = 5;
const SYMBOL = /^[A-Z0-9.\-=&^]{1,32}$/;

type Supabase = Awaited<ReturnType<typeof createClient>>;

const failed = (message: string): ImportResult => ({
  status: "error",
  message,
  rows: [],
  counts: { ok: 0, error: 0, duplicate: 0 },
});

/**
 * Check a CSV file of transactions (commit = false) or import it (commit = true).
 *
 * Every row is validated like the form (TransactionInput), then the whole file against the ledger
 * rules (no oversell, no negative cash at the end of a day). Rows that match a transaction already
 * in the portfolio (same asset, type, day, quantity and price) are skipped, so importing the same
 * file twice adds nothing. Nothing is written unless every other row is valid; the rows go in as
 * one insert, which Postgres applies all or nothing.
 */
export async function importTransactions(portfolioId: string, csv: string, commit: boolean): Promise<ImportResult> {
  await getCurrentUser();
  const pid = PortfolioId.safeParse(portfolioId);
  if (!pid.success) return failed("Portfolio not found");
  const supabase = await createClient();
  const { data: portfolio } = await supabase.from("portfolios").select("id").eq("id", pid.data).maybeSingle();
  if (!portfolio) return failed("Portfolio not found");

  const parsed = readTransactionsCsv(csv);
  if (!parsed.ok) return failed(parsed.message);

  const checks = parsed.records.map((r) => ({ record: r, check: classifyRecord(r.values) }));
  const symbols = [...new Set(checks.flatMap(({ check }) => (check.ok && check.symbol ? [check.symbol] : [])))];
  const [assets, cash, existing] = await Promise.all([
    resolveSymbols(supabase, symbols),
    listCashAssets(),
    listTransactions(pid.data),
  ]);

  const usdDates = checks.flatMap(({ record, check }) =>
    check.ok && !record.values.fx_rate && isUsd(check, assets) ? [check.date] : [],
  );
  const fx = usdDates.length ? await fxSeries(supabase, usdDates.reduce((a, b) => (a < b ? a : b))) : [];

  const rows: ImportRow[] = [];
  const candidates: { line: number; txn: LedgerTxn; asset: AssetRef }[] = [];
  const base = Date.now();
  for (const [index, { record, check }] of checks.entries()) {
    const row = describe(record);
    rows.push(row);
    if (!check.ok) {
      Object.assign(row, { status: "error", message: check.message });
      continue;
    }
    const asset = check.symbol ? assets.get(check.symbol) : cash.find((a) => a.currency === check.currency);
    if (!asset || "error" in asset) {
      Object.assign(row, { status: "error", message: asset?.error ?? "Asset not found" });
      continue;
    }
    row.label = asset.assetClass === "cash" ? `Cash ${asset.currency}` : asset.displaySymbol;
    row.date = check.date;
    row.type = TXN_TYPE_LABEL[check.type];
    const input = TransactionInput.safeParse(toFormValues(record.values, check, asset.id));
    if (!input.success) {
      const errors = Object.values(transactionFieldErrors(input.error));
      Object.assign(row, { status: "error", message: errors.join(" · ") || "Incomplete data" });
      continue;
    }
    let rate = "1";
    if (asset.currency !== "THB") {
      const found = input.data.fx ?? rateOn(fx, input.data.date);
      if (!found) {
        Object.assign(row, { status: "error", message: "No exchange rate for that day. Fill in fx_rate (THB per 1 USD)." });
        continue;
      }
      rate = found;
    }
    const amounts = amountsOf(input.data, asset);
    const txn: LedgerTxn = {
      id: `import-${record.line}`,
      isAuto: false,
      type: input.data.type,
      asset,
      ...amounts,
      fxRateToThb: rate,
      tradedAt: tradedAtOf(input.data.date),
      createdAt: new Date(base + index).toISOString(),
    };
    if (isDuplicate(txn, existing)) {
      Object.assign(row, { status: "duplicate", message: "Matches an existing transaction; this row will be skipped" });
      continue;
    }
    txn.quantity = closeGoldPosition([...existing, ...candidates.map((c) => c.txn)], txn);
    candidates.push({ line: record.line, txn, asset });
    Object.assign(row, { status: "ok", note: input.data.note });
  }

  // Ledger rules over the valid rows, even when others need fixing, so every problem shows at once.
  const symbolOf = new Map<string, string>([
    ...existing.map((t) => [t.asset.id, t.asset.displaySymbol] as const),
    ...candidates.map((c) => [c.asset.id, c.asset.displaySymbol] as const),
  ]);
  const breach = firstBreach(existing, candidates, symbolOf);
  if (breach) {
    Object.assign(rows.find((r) => r.line === breach.line)!, { status: "error", message: breach.message });
  }

  const counts = {
    ok: rows.filter((r) => r.status === "ok").length,
    error: rows.filter((r) => r.status === "error").length,
    duplicate: rows.filter((r) => r.status === "duplicate").length,
  };
  const preview = (message?: string): ImportResult => ({ status: "preview", message, rows, counts });
  if (counts.error > 0) return preview(`${formatNumber(counts.error, 0)} ${counts.error === 1 ? "row needs" : "rows need"} fixing before import`);
  if (counts.ok === 0) return preview("No new transactions to import");
  if (!commit) return preview();

  const notes = new Map(rows.map((r) => [r.line, r.note ?? null]));
  const insert = candidates.map(({ line, txn }) => ({
    ...toDbRow({
      asset_id: txn.asset.id,
      type: txn.type as TransactionInput["type"],
      quantity: txn.quantity,
      price: txn.price,
      fee: txn.fee,
      amount: txn.amount,
      fx_rate_to_thb: txn.fxRateToThb,
      traded_at: txn.tradedAt,
      note: notes.get(line) ?? null,
    }),
    portfolio_id: pid.data,
  }));
  const { error } = await supabase.from("transactions").insert(insert);
  if (error) {
    console.error("importTransactions insert failed", error.message);
    return { ...preview("Import failed. Please try again."), status: "error" };
  }
  const from = candidates.map((c) => c.txn.tradedAt.slice(0, 10)).reduce((a, b) => (a < b ? a : b));
  const warning = await refreshAfterWrite(supabase, pid.data, from);
  return { status: "imported", message: `Imported ${formatNumber(counts.ok, 0)} ${counts.ok === 1 ? "transaction" : "transactions"}`, warning, rows, counts };
}

/**
 * The row that first breaks a ledger rule (oversell, cash below zero at the end of a day), if any.
 * Rows are taken in date order: a later row cannot undo an earlier breach, so whether the first k
 * rows break a rule only goes from no to yes as k grows, and a binary search finds the row that
 * tips it in about log2(n) checks.
 */
function firstBreach(
  existing: Parameters<typeof ruleBroken>[0],
  candidates: readonly { line: number; txn: LedgerTxn }[],
  symbols: Map<string, string>,
): { line: number; message: string } | null {
  const sorted = [...candidates].sort(
    (a, b) => a.txn.tradedAt.localeCompare(b.txn.tradedAt) || a.txn.createdAt.localeCompare(b.txn.createdAt),
  );
  const check = (k: number) =>
    ruleBroken(existing, [...existing, ...sorted.slice(0, k).map((c) => c.txn)], symbols);
  const all = check(sorted.length);
  if (!all) return null;
  let lo = 1;
  let hi = sorted.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (check(mid)) hi = mid;
    else lo = mid + 1;
  }
  return { line: sorted[lo - 1]!.line, message: (check(lo) ?? all).message };
}

function describe(record: CsvRecord): ImportRow {
  const v = record.values;
  return {
    line: record.line,
    status: "error",
    date: v.date,
    type: v.type,
    label: v.symbol || v.currency,
    quantity: v.quantity,
    price: v.price,
    amount: v.amount,
  };
}

function isUsd(
  check: { symbol: string | null; currency: "THB" | "USD" | null },
  assets: Map<string, AssetRef | { error: string }>,
): boolean {
  if (check.currency) return check.currency === "USD";
  const a = check.symbol ? assets.get(check.symbol) : undefined;
  return !!a && !("error" in a) && a.currency === "USD";
}

function isDuplicate(t: LedgerTxn, existing: readonly LedgerTxn[]): boolean {
  const day = t.tradedAt.slice(0, 10);
  return existing.some(
    (e) =>
      !e.isAuto &&
      e.asset.id === t.asset.id &&
      e.type === t.type &&
      new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok" }).format(new Date(e.tradedAt)) === day &&
      new Decimal(e.quantity).eq(t.quantity) &&
      new Decimal(e.price).eq(t.price),
  );
}

/**
 * Catalog assets by symbol: the provider symbol first (PTT.BK, GC=F), then the display symbol (PTT,
 * GOLD). A symbol the catalog does not know is added through the quant service (as the search box
 * does), up to MAX_NEW_SYMBOLS per file.
 */
async function resolveSymbols(supabase: Supabase, symbols: string[]): Promise<Map<string, AssetRef | { error: string }>> {
  const out = new Map<string, AssetRef | { error: string }>();
  if (symbols.length === 0) return out;
  const [byProvider, byDisplay] = await Promise.all([
    supabase.from("assets").select(ASSET_COLUMNS).in("provider_symbol", symbols),
    supabase.from("assets").select(ASSET_COLUMNS).in("display_symbol", symbols),
  ]);
  const provider = new Map((byProvider.data ?? []).map((a) => [a.provider_symbol.toUpperCase(), a]));
  const display = new Map<string, NonNullable<typeof byDisplay.data>>();
  for (const a of byDisplay.data ?? []) display.set(a.display_symbol.toUpperCase(), [...(display.get(a.display_symbol.toUpperCase()) ?? []), a]);

  let added = 0;
  for (const s of symbols) {
    const exact = provider.get(s);
    const shown = display.get(s) ?? [];
    if (exact && exact.asset_class !== "cash") {
      out.set(s, toAssetRef(exact));
    } else if (shown.length === 1 && shown[0]!.asset_class !== "cash") {
      out.set(s, toAssetRef(shown[0]!));
    } else if (shown.length > 1) {
      out.set(s, { error: `Symbol ${s} matches several assets. Use the full symbol, e.g. ${shown[0]!.provider_symbol}` });
    } else if (!SYMBOL.test(s)) {
      out.set(s, { error: `Invalid symbol "${s}"` });
    } else if (added >= MAX_NEW_SYMBOLS) {
      out.set(s, { error: `${s} is not in the catalog. Up to ${MAX_NEW_SYMBOLS} new assets can be added per import; import this file again.` });
    } else {
      added += 1;
      const ensured = await ensureAsset(s);
      if (!ensured.ok) {
        const hint = /^[A-Z]+$/.test(s) ? ` (for Thai stocks add .BK, e.g. ${s}.BK)` : "";
        out.set(s, { error: `${ensured.message}${hint}` });
        continue;
      }
      const { data } = await supabase.from("assets").select(ASSET_COLUMNS).eq("id", ensured.assetId).maybeSingle();
      out.set(s, data && data.asset_class !== "cash" ? toAssetRef(data) : { error: `Symbol ${s} not found` });
    }
  }
  return out;
}

/** USDTHB from the last rate before `from` onward, oldest first. */
async function fxSeries(supabase: Supabase, from: string): Promise<{ date: string; rate: string }[]> {
  const start = new Date(`${from}T00:00:00Z`);
  start.setUTCDate(start.getUTCDate() - 14);
  const rows = await fetchAllPages((lo, hi) =>
    supabase
      .from("fx_daily")
      .select("date, rate::text")
      .eq("pair", "USDTHB")
      .gte("date", start.toISOString().slice(0, 10))
      .order("date", { ascending: true })
      .range(lo, hi),
  );
  return rows as unknown as { date: string; rate: string }[];
}

function rateOn(series: readonly { date: string; rate: string }[], date: string): string | null {
  let found: string | null = null;
  for (const r of series) {
    if (r.date > date) break;
    found = r.rate;
  }
  return found;
}
