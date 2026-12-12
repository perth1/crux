import Decimal from "decimal.js";

import { parseDecimal } from "./schema";

/**
 * The three linked trade inputs of the transaction form, as typed (strings):
 * - editing value or price recomputes quantity = value / price
 * - editing quantity recomputes value = quantity x price
 * Only quantity and price are submitted; value is a typing aid.
 */
export interface TradeInputs {
  value: string;
  price: string;
  quantity: string;
}

/** Quantity is rounded down so the computed value never exceeds what was typed. */
const QUANTITY_DECIMALS = 8;
const VALUE_DECIMALS = 2;

const positive = (raw: string): Decimal | null => {
  const v = parseDecimal(raw);
  if (!v) return null;
  const d = new Decimal(v);
  return d.gt(0) ? d : null;
};

const plain = (d: Decimal, places: number, rounding: Decimal.Rounding) =>
  d.toDecimalPlaces(places, rounding).toFixed(); // toFixed() with no args never uses exponent notation

function quantityFrom(value: string, price: string): string | null {
  const v = positive(value);
  const p = positive(price);
  return v && p ? plain(v.div(p), QUANTITY_DECIMALS, Decimal.ROUND_DOWN) : null;
}

function valueFrom(quantity: string, price: string): string | null {
  const q = positive(quantity);
  const p = positive(price);
  return q && p ? plain(q.mul(p), VALUE_DECIMALS, Decimal.ROUND_HALF_UP) : null;
}

export function withValue(t: TradeInputs, value: string): TradeInputs {
  const quantity = quantityFrom(value, t.price);
  return { ...t, value, quantity: quantity ?? (value.trim() === "" ? "" : t.quantity) };
}

export function withPrice(t: TradeInputs, price: string): TradeInputs {
  // A value already typed drives the quantity; with no value yet, a typed quantity drives the value.
  if (positive(t.value)) {
    const quantity = quantityFrom(t.value, price);
    if (quantity !== null) return { ...t, price, quantity };
  }
  const value = valueFrom(t.quantity, price);
  return { ...t, price, value: value ?? t.value };
}

export function withQuantity(t: TradeInputs, quantity: string): TradeInputs {
  const value = valueFrom(quantity, t.price);
  return { ...t, quantity, value: value ?? (quantity.trim() === "" ? "" : t.value) };
}

/** Initial value for a form restored from quantity and price (edit, or a failed submit). */
export function initialTrade(quantity: string, price: string): TradeInputs {
  return { quantity, price, value: valueFrom(quantity, price) ?? "" };
}
