import Decimal from "decimal.js";

import { formatNumber } from "@/lib/format";

import type { TransactionRow } from "./data";
import type { FormTxnType, TransactionFormValues } from "./schema";

/**
 * CSV import / export of transactions (PLAN.md §12 Phase 8). Pure: shared by the import action,
 * the export route and the tests.
 *
 * One row per transaction, in the units the form uses:
 *   date,type,symbol,quantity,price,fee,amount,currency,fx_rate,unit,note
 * - buy / sell: symbol, quantity, price (per unit, asset currency), fee optional
 * - deposit / withdraw: currency (or symbol THB / USD) and amount
 * - fx_rate: baht per US dollar for USD rows; blank = the rate stored for that day
 * - unit: gold only, "baht" (baht-weight, default) or "oz"
 * Thai headers and type names are accepted too (วันที่, ประเภท, ซื้อ, ขาย, ฝาก, ถอน …), and dates as
 * YYYY-MM-DD or DD/MM/YYYY in either the Christian or the Buddhist era.
 */

export const CSV_COLUMNS = [
  "date",
  "type",
  "symbol",
  "quantity",
  "price",
  "fee",
  "amount",
  "currency",
  "fx_rate",
  "unit",
  "note",
] as const;
export type CsvColumn = (typeof CSV_COLUMNS)[number];

export const MAX_IMPORT_ROWS = 2000;
export const MAX_IMPORT_BYTES = 512 * 1024;

const HEADER_ALIASES: Record<string, CsvColumn> = {
  date: "date",
  "trade date": "date",
  วันที่: "date",
  type: "type",
  ประเภท: "type",
  symbol: "symbol",
  ticker: "symbol",
  สัญลักษณ์: "symbol",
  หลักทรัพย์: "symbol",
  สินทรัพย์: "symbol",
  quantity: "quantity",
  qty: "quantity",
  shares: "quantity",
  จำนวน: "quantity",
  price: "price",
  ราคา: "price",
  fee: "fee",
  commission: "fee",
  ค่าธรรมเนียม: "fee",
  amount: "amount",
  จำนวนเงิน: "amount",
  currency: "currency",
  สกุลเงิน: "currency",
  fx_rate: "fx_rate",
  fx: "fx_rate",
  อัตราแลกเปลี่ยน: "fx_rate",
  unit: "unit",
  หน่วย: "unit",
  note: "note",
  บันทึก: "note",
  หมายเหตุ: "note",
};

const TYPE_ALIASES: Record<string, FormTxnType> = {
  buy: "buy",
  b: "buy",
  ซื้อ: "buy",
  sell: "sell",
  s: "sell",
  ขาย: "sell",
  deposit: "deposit",
  ฝาก: "deposit",
  ฝากเงิน: "deposit",
  withdraw: "withdraw",
  withdrawal: "withdraw",
  ถอน: "withdraw",
  ถอนเงิน: "withdraw",
};

const UNIT_ALIASES: Record<string, "baht" | "oz"> = {
  baht: "baht",
  บาท: "baht",
  บาททองคำ: "baht",
  oz: "oz",
  ounce: "oz",
  ออนซ์: "oz",
};

/** RFC 4180: quoted fields, "" inside quotes, CRLF or LF, a leading BOM. Blank lines are dropped. */
export function parseCsv(text: string): { line: number; cells: string[] }[] {
  const rows: { line: number; cells: string[] }[] = [];
  let cells: string[] = [];
  let field = "";
  let quoted = false;
  let line = 1;
  let rowLine = 1;
  const src = text.replace(/^﻿/, "");
  const endRow = () => {
    cells.push(field);
    if (cells.some((c) => c.trim() !== "")) rows.push({ line: rowLine, cells });
    cells = [];
    field = "";
  };
  for (let i = 0; i < src.length; i++) {
    const ch = src[i]!;
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else {
        if (ch === "\n") line++;
        field += ch;
      }
    } else if (ch === '"' && field === "") {
      quoted = true;
    } else if (ch === ",") {
      cells.push(field);
      field = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i++;
      endRow();
      line++;
      rowLine = line;
    } else {
      field += ch;
    }
  }
  if (field !== "" || cells.length > 0) endRow();
  return rows;
}

/** YYYY-MM-DD from "2026-01-05", "5/1/2026" (day first) or a Buddhist-era year; null if invalid. */
export function normalizeDate(raw: string): string | null {
  const s = raw.trim();
  let y: number, m: number, d: number;
  let match = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s);
  if (match) {
    [y, m, d] = [Number(match[1]), Number(match[2]), Number(match[3])];
  } else if ((match = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s))) {
    [d, m, y] = [Number(match[1]), Number(match[2]), Number(match[3])];
  } else {
    return null;
  }
  if (y >= 2400) y -= 543;
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null;
  return `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

export interface CsvRecord {
  /** Line number in the file (1 = header), for messages. */
  line: number;
  values: Record<CsvColumn, string>;
}

export type CsvParseResult =
  | { ok: true; records: CsvRecord[] }
  | { ok: false; message: string };

/** Header row → column map, then one record per data row. */
export function readTransactionsCsv(text: string): CsvParseResult {
  if (new TextEncoder().encode(text).length > MAX_IMPORT_BYTES) {
    return { ok: false, message: `The file is larger than ${MAX_IMPORT_BYTES / 1024} KB` };
  }
  const rows = parseCsv(text);
  const [header, ...data] = rows;
  if (!header) return { ok: false, message: "The file is empty" };
  const columns = header.cells.map((c) => HEADER_ALIASES[c.trim().toLowerCase()] ?? null);
  const missing = (["date", "type"] as const).filter((c) => !columns.includes(c));
  if (missing.length) {
    return {
      ok: false,
      message: `Column ${missing.join(", ")} not found in the first row (supported headers: ${CSV_COLUMNS.join(", ")})`,
    };
  }
  if (data.length === 0) return { ok: false, message: "The file has no transactions" };
  if (data.length > MAX_IMPORT_ROWS) {
    return { ok: false, message: `Up to ${formatNumber(MAX_IMPORT_ROWS, 0)} transactions can be imported at once` };
  }
  const records = data.map(({ line, cells }) => {
    const values = Object.fromEntries(CSV_COLUMNS.map((c) => [c, ""])) as Record<CsvColumn, string>;
    columns.forEach((col, i) => {
      if (col) values[col] = (cells[i] ?? "").trim();
    });
    return { line, values };
  });
  return { ok: true, records };
}

export type RecordCheck =
  | { ok: true; type: FormTxnType; date: string; symbol: string | null; currency: "THB" | "USD" | null }
  | { ok: false; message: string };

/** What a record is, before asset lookup and amount validation. */
export function classifyRecord(v: Record<CsvColumn, string>): RecordCheck {
  const typeKey = v.type.trim().toLowerCase();
  const type = TYPE_ALIASES[typeKey];
  if (!type) {
    if (["dividend", "ปันผล", "เงินปันผล"].includes(typeKey)) {
      return { ok: false, message: "Dividends are recorded automatically on the ex-date; no need to import them" };
    }
    return { ok: false, message: `Unknown type "${v.type}" (use buy, sell, deposit or withdraw)` };
  }
  const date = normalizeDate(v.date);
  if (!date) return { ok: false, message: `Invalid date "${v.date}" (use YYYY-MM-DD or DD/MM/YYYY)` };
  if (v.unit.trim() && !UNIT_ALIASES[v.unit.trim().toLowerCase()]) {
    return { ok: false, message: `Invalid unit "${v.unit}" (gold uses baht or oz)` };
  }

  const symbol = v.symbol.trim().toUpperCase() || null;
  if (type === "deposit" || type === "withdraw") {
    const cur = (v.currency.trim() || symbol?.replace(/^CASH-/, "") || "").toUpperCase();
    if (cur !== "THB" && cur !== "USD") return { ok: false, message: "Deposits and withdrawals need a currency: THB or USD" };
    return { ok: true, type, date, symbol: null, currency: cur };
  }
  if (!symbol) return { ok: false, message: "Buys and sells need a symbol" };
  return { ok: true, type, date, symbol, currency: null };
}

/** The form's values for a record whose asset was resolved (assetId) — validated by TransactionInput. */
export function toFormValues(
  v: Record<CsvColumn, string>,
  check: Extract<RecordCheck, { ok: true }>,
  assetId: string | null,
): TransactionFormValues {
  const cash = check.type === "deposit" || check.type === "withdraw";
  return {
    type: check.type,
    assetId: assetId ?? "",
    symbol: "",
    assetLabel: "",
    currency: check.currency ?? "",
    date: check.date,
    quantity: cash ? "" : v.quantity,
    price: cash ? "" : v.price,
    fee: cash ? "" : v.fee,
    // A deposit written with the amount in the quantity column is still a deposit of that amount.
    amount: cash ? v.amount || v.quantity : "",
    fx: v.fx_rate,
    unit: UNIT_ALIASES[v.unit.trim().toLowerCase()] ?? "",
    note: v.note,
  };
}

/** A spreadsheet must not run a note as a formula (CSV injection): prefix it with a quote. */
function cell(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

const plain = (v: string) => new Decimal(v).toFixed();

/**
 * The ledger as CSV, oldest first, readable by readTransactionsCsv. Automatic dividends are left
 * out (the system books them again); gold is written in ounces, exactly as stored.
 */
export function toTransactionsCsv(rows: readonly TransactionRow[]): string {
  const lines = [CSV_COLUMNS.join(",")];
  const ordered = [...rows]
    .filter((r) => !r.isAuto)
    .sort((a, b) => a.tradedAt.localeCompare(b.tradedAt) || a.createdAt.localeCompare(b.createdAt));
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok" });
  for (const r of ordered) {
    const cash = r.asset.assetClass === "cash";
    const values: Record<CsvColumn, string> = {
      date: day.format(new Date(r.tradedAt)),
      type: r.type,
      symbol: cash ? "" : r.asset.displaySymbol,
      quantity: cash || r.type === "dividend" ? "" : plain(r.quantity),
      price: cash || r.type === "dividend" ? "" : plain(r.price),
      fee: Number(r.fee) === 0 ? "" : plain(r.fee),
      amount: cash ? plain(r.quantity) : r.type === "dividend" ? plain(r.amount) : "",
      currency: r.asset.currency,
      fx_rate: r.asset.currency === "THB" ? "" : plain(r.fxRateToThb),
      unit: r.asset.assetClass === "gold" ? "oz" : "",
      note: r.note ?? "",
    };
    lines.push(CSV_COLUMNS.map((c) => cell(values[c])).join(","));
  }
  return `${lines.join("\r\n")}\r\n`;
}

/** The downloadable template: the header and one example of each type. */
export const CSV_TEMPLATE = [
  CSV_COLUMNS.join(","),
  "2026-01-05,deposit,,,,,100000,THB,,,Salary",
  "2026-01-06,buy,PTT,1000,34.25,53.40,,,,,",
  "2026-01-06,deposit,,,,,1000,USD,33.80,,",
  "2026-01-07,buy,AAPL,2,245.10,0,,,,,",
  "2026-01-08,buy,GOLD,1,42500,,,,,baht,1 baht-weight gold bar",
  "2026-02-03,sell,PTT,500,35.00,27.30,,,,,",
  "",
].join("\r\n");
