import { z } from "zod";

import type { TxnType } from "@/lib/portfolio/holdings";

/** Shared client/server validation for the transaction form — mirrors the DB constraints. */

/**
 * Types a user can record. Dividends are booked automatically from the provider's ex-dates
 * (rows with is_auto); "fee" and hand-entered dividends exist only in older data.
 */
export const TXN_TYPES = ["buy", "sell", "deposit", "withdraw"] as const satisfies readonly TxnType[];
export type FormTxnType = (typeof TXN_TYPES)[number];

/** One-line explanation under each choice in the type dropdown. */
export const TXN_TYPE_HINT: Record<FormTxnType, string> = {
  buy: "Buy an asset with the portfolio's cash",
  sell: "Sell an asset; the proceeds go to the portfolio's cash",
  deposit: "Add cash to the portfolio",
  withdraw: "Take cash out of the portfolio",
};

export const TXN_TYPE_LABEL: Record<TxnType, string> = {
  buy: "Buy",
  sell: "Sell",
  dividend: "Dividend",
  deposit: "Deposit",
  withdraw: "Withdraw",
  fee: "Fee",
};

/** Types recorded against a cash asset (CASH-THB / CASH-USD) rather than a security ("fee": old data). */
export const CASH_TYPES: readonly TxnType[] = ["deposit", "withdraw", "fee"];
export const isCashType = (t: TxnType) => CASH_TYPES.includes(t);

export const NOTE_MAX = 280;
const MAX_INTEGER_DIGITS = 18; // numeric(28, 10)
const MAX_DECIMALS = 10;

/** Today's date in Bangkok as YYYY-MM-DD. */
export function bangkokToday(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok" }).format(now);
}

/** A trade date is stored as noon Bangkok time, so its calendar day never shifts. */
export const tradedAtOf = (date: string) => `${date}T12:00:00+07:00`;

/** "1,234.50" → "1234.50"; "" → null; anything else → undefined (invalid). */
export function parseDecimal(raw: unknown): string | null | undefined {
  if (raw === null || raw === undefined) return null;
  const s = String(raw).replace(/[,\s]/g, "");
  if (s === "") return null;
  const match = /^(\d+)(?:\.(\d+))?$/.exec(s);
  if (!match) return undefined;
  const [, int = "", frac = ""] = match;
  if (int.replace(/^0+/, "").length > MAX_INTEGER_DIGITS || frac.length > MAX_DECIMALS) return undefined;
  return s;
}

const isPositive = (v: string | null | undefined): v is string => !!v && /[1-9]/.test(v);

const decimalField = z.unknown().transform((raw, ctx) => {
  const v = parseDecimal(raw);
  if (v === undefined) {
    ctx.addIssue({ code: "custom", message: "Enter a valid number (up to 10 decimal places)" });
    return z.NEVER;
  }
  return v;
});

export const TransactionInput = z
  .object({
    type: z.enum(TXN_TYPES, { error: "Choose a transaction type" }),
    /** Catalog asset id, for buy / sell. */
    assetId: z.uuid().optional().or(z.literal("").transform(() => undefined)),
    /** Provider symbol of a search hit that is not in the catalog yet. */
    symbol: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z0-9.\-=&^]{1,32}$/)
      .optional()
      .or(z.literal("").transform(() => undefined)),
    /** Currency of a deposit / withdraw. */
    currency: z.enum(["THB", "USD"]).optional().or(z.literal("").transform(() => undefined)),
    date: z
      .string({ error: "Choose a date" })
      .regex(/^\d{4}-\d{2}-\d{2}$/, { error: "Choose a date" })
      .refine((d) => d >= "1990-01-01", { error: "The date can't be before 1990" })
      .refine((d) => d <= bangkokToday(), { error: "The date can't be in the future" }),
    quantity: decimalField,
    price: decimalField,
    fee: decimalField,
    amount: decimalField,
    fx: decimalField,
    /** Only sent for gold; absent or "" otherwise. */
    unit: z
      .union([z.enum(["oz", "baht"]), z.literal("").transform(() => "baht" as const)])
      .default("baht"),
    note: z
      .string()
      .trim()
      .max(NOTE_MAX, { error: `Notes can be up to ${NOTE_MAX} characters` })
      .optional()
      .transform((v) => (v ? v : null)),
  })
  .superRefine((v, ctx) => {
    const issue = (path: string, message: string) => ctx.addIssue({ code: "custom", path: [path], message });

    if (isCashType(v.type)) {
      if (!v.currency) issue("currency", "Choose a currency");
      if (!isPositive(v.amount)) issue("amount", "Enter an amount greater than 0");
    } else {
      if (!v.assetId && !v.symbol) issue("asset", "Choose an asset");
      if (!isPositive(v.quantity)) issue("quantity", "Enter a quantity greater than 0");
      if (!isPositive(v.price)) issue("price", "Enter a price greater than 0");
    }
    if (v.fx !== null && !isPositive(v.fx)) issue("fx", "The exchange rate must be greater than 0");
  });

export type TransactionInput = z.output<typeof TransactionInput>;

export type TransactionField =
  | "type"
  | "asset"
  | "currency"
  | "date"
  | "quantity"
  | "price"
  | "fee"
  | "amount"
  | "fx"
  | "note";

const FIELDS = new Set<string>([
  "type",
  "asset",
  "currency",
  "date",
  "quantity",
  "price",
  "fee",
  "amount",
  "fx",
  "note",
]);

export function transactionFieldErrors(error: z.ZodError): Partial<Record<TransactionField, string>> {
  const out: Partial<Record<TransactionField, string>> = {};
  for (const issue of error.issues) {
    const raw = String(issue.path[0] ?? "");
    const field = (raw === "assetId" || raw === "symbol" ? "asset" : raw) as TransactionField;
    if (FIELDS.has(field) && !out[field]) out[field] = issue.message;
  }
  return out;
}

/** Raw form values, echoed back on error so the form keeps what was typed. */
export type TransactionFormValues = Record<
  "type" | "assetId" | "symbol" | "assetLabel" | "currency" | "date" | "quantity" | "price" | "fee" | "amount" | "fx" | "unit" | "note",
  string
>;

export interface TransactionFormState {
  status: "idle" | "error" | "success";
  message?: string;
  /** Saved, but something after the save did not finish (shown as a warning toast). */
  warning?: string;
  fieldErrors?: Partial<Record<TransactionField, string>>;
  values?: TransactionFormValues;
}

export const TransactionId = z.uuid({ error: "Transaction not found" });
