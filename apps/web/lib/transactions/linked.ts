import Decimal from "decimal.js";

import { parseDecimal } from "./schema";

export type TradeField = "value" | "price" | "quantity";

/**
 * The three linked trade inputs of the transaction form, as typed (strings). Two are the user's,
 * the third is computed from them:
 * - value + price → quantity = value / price
 * - quantity + price → value = quantity x price
 * - value + quantity → price = value / quantity
 * Value and quantity typed together always win over price: that is what a broker slip states (the
 * amount paid and the units received), while the price it prints is usually rounded, so a quantity
 * derived from it drifts from the broker's. Only quantity and price are submitted.
 */
export interface TradeInputs {
  value: string;
  price: string;
  quantity: string;
  /** Fields the user typed (not computed), newest first. */
  typed: TradeField[];
}

/** Quantity is rounded down so the computed value never exceeds what was typed. */
const QUANTITY_DECIMALS = 8;
const VALUE_DECIMALS = 2;
/** The scale of transactions.price (numeric(28,10)), so quantity x price lands on the typed value. */
const PRICE_DECIMALS = 10;

const positive = (raw: string): Decimal | null => {
  const v = parseDecimal(raw);
  if (!v) return null;
  const d = new Decimal(v);
  return d.gt(0) ? d : null;
};

const plain = (d: Decimal, places: number, rounding: Decimal.Rounding) =>
  d.toDecimalPlaces(places, rounding).toFixed(); // toFixed() with no args never uses exponent notation

function compute(t: TradeInputs, field: TradeField): string | null {
  const value = positive(t.value);
  const price = positive(t.price);
  const quantity = positive(t.quantity);
  switch (field) {
    case "quantity":
      return value && price ? plain(value.div(price), QUANTITY_DECIMALS, Decimal.ROUND_DOWN) : null;
    case "value":
      return quantity && price ? plain(quantity.mul(price), VALUE_DECIMALS, Decimal.ROUND_HALF_UP) : null;
    case "price":
      // Rounded down, so quantity x price never exceeds the amount paid on the slip.
      return value && quantity ? plain(value.div(quantity), PRICE_DECIMALS, Decimal.ROUND_DOWN) : null;
  }
}

/** The field recomputed when `field` is edited, given what the user typed before. */
export function derivedField(field: TradeField, typed: TradeField[]): TradeField {
  if (field === "value") return typed.includes("quantity") ? "price" : "quantity";
  if (field === "quantity") return typed.includes("value") ? "price" : "value";
  // Editing the price recomputes whichever of value / quantity the user typed less recently.
  const v = typed.indexOf("value");
  const q = typed.indexOf("quantity");
  return v !== -1 && (q === -1 || v < q) ? "quantity" : "value";
}

/** Applies one edit to `field` and recomputes the derived field. */
export function withField(t: TradeInputs, field: TradeField, raw: string): TradeInputs {
  const target = derivedField(field, t.typed);
  const rest = t.typed.filter((f) => f !== field && f !== target);
  const typed = raw.trim() === "" ? rest : [field, ...rest];
  const next: TradeInputs = { ...t, [field]: raw, typed };
  const computed = compute(next, target);
  if (computed !== null) return { ...next, [target]: computed };
  // Clearing a field clears what was computed from it; invalid input leaves it alone.
  return raw.trim() === "" ? { ...next, [target]: "" } : next;
}

export const withValue = (t: TradeInputs, raw: string) => withField(t, "value", raw);
export const withPrice = (t: TradeInputs, raw: string) => withField(t, "price", raw);
export const withQuantity = (t: TradeInputs, raw: string) => withField(t, "quantity", raw);

/**
 * Initial state for a form restored from quantity and price (edit, or a failed submit). A saved
 * trade is anchored on its value and quantity, like a slip: editing either reprices it.
 */
export function initialTrade(quantity: string, price: string): TradeInputs {
  const value = compute({ quantity, price, value: "", typed: [] }, "value");
  if (value === null) return { quantity, price, value: "", typed: quantity ? ["quantity"] : [] };
  return { quantity, price, value, typed: ["quantity", "value"] };
}
