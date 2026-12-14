import Decimal from "decimal.js";

import type { PickedAsset } from "@/components/transactions/AssetPicker";
import type { EditableTransaction } from "@/components/transactions/TransactionForm";
import { goldPriceToPerOz, goldQuantityToOz, ozToBahtGold, perOzToPerBahtGold } from "@/lib/portfolio/gold";
import { unitsOf } from "@/lib/portfolio/holdings";

import type { TransactionRow } from "./data";
import { isCashType } from "./schema";

/** Calendar day in Bangkok, YYYY-MM-DD. */
export const bangkokDate = (iso: string) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok" }).format(new Date(iso));

const trim = (d: Decimal, places: number) => d.toDecimalPlaces(places).toFixed();

/** Signed cash movement in the asset's currency: what the row did to the cash balance. */
export function cashEffect(t: TransactionRow): Decimal {
  const q = new Decimal(t.quantity);
  const p = new Decimal(t.price);
  const fee = new Decimal(t.fee);
  switch (t.type) {
    case "buy":
      return q.mul(p).add(fee).neg();
    case "sell":
      return q.mul(p).sub(fee);
    case "dividend":
      return new Decimal(t.amount).sub(fee);
    case "deposit":
      return q;
    default:
      return q.neg(); // withdraw, fee
  }
}

/**
 * A buy or sell entered before a stock split: its share count in today's units (as holdings count
 * it), or null when no split applies.
 */
export function splitUnits(t: TransactionRow): string | null {
  if (t.type !== "buy" && t.type !== "sell") return null;
  const units = unitsOf(t);
  return units.eq(t.quantity) ? null : units.toString();
}

/** Quantity and unit price as shown: gold in baht-weight, everything else as stored. */
export function displayAmounts(t: TransactionRow): { quantity: string; price: string } {
  if (t.asset.assetClass === "gold") {
    return {
      quantity: trim(ozToBahtGold(t.quantity), 4),
      price: trim(perOzToPerBahtGold(t.price), 2),
    };
  }
  return { quantity: t.quantity, price: t.price };
}

/**
 * The shortest baht-weight figure that converts back to exactly the stored ounce figure, or null.
 * Gold entered in baht-weight reopens in baht-weight; anything else stays in ounces, unrounded.
 */
function inBaht(stored: string, toBaht: (v: string) => Decimal, toOz: (v: Decimal) => Decimal): string | null {
  const exact = toBaht(stored);
  for (let places = 0; places <= 10; places++) {
    const candidate = exact.toDecimalPlaces(places);
    if (toOz(candidate).eq(stored)) return candidate.toFixed();
  }
  return null;
}

function goldForm(t: TransactionRow): { unit: "oz" | "baht"; quantity: string; price: string } {
  const quantity = inBaht(t.quantity, ozToBahtGold, (v) => goldQuantityToOz(v, "baht"));
  const price = inBaht(t.price, perOzToPerBahtGold, (v) => goldPriceToPerOz(v, "baht"));
  return quantity && price
    ? { unit: "baht", quantity, price }
    : { unit: "oz", quantity: new Decimal(t.quantity).toFixed(), price: new Decimal(t.price).toFixed() };
}

/** Form defaults for editing a stored row. */
export function toEditable(t: TransactionRow): EditableTransaction {
  const cash = isCashType(t.type);
  const asset: PickedAsset | null = cash
    ? null
    : {
        assetId: t.asset.id,
        providerSymbol: t.asset.providerSymbol,
        displaySymbol: t.asset.displaySymbol,
        name: t.asset.name,
        assetClass: t.asset.assetClass,
        currency: t.asset.currency,
      };
  // toFixed() with no argument never switches to exponent notation (5e-7), which the form rejects.
  const plain = (v: string) => new Decimal(v).toFixed();
  const trade =
    t.asset.assetClass === "gold" ? goldForm(t) : { unit: "oz" as const, quantity: plain(t.quantity), price: plain(t.price) };
  return {
    id: t.id,
    asset,
    values: {
      type: t.type,
      assetId: asset?.assetId ?? "",
      symbol: "",
      assetLabel: asset ? JSON.stringify(asset) : "",
      currency: t.asset.currency,
      date: bangkokDate(t.tradedAt),
      quantity: cash || t.type === "dividend" ? "" : trade.quantity,
      price: cash || t.type === "dividend" ? "" : trade.price,
      fee: new Decimal(t.fee).isZero() ? "" : plain(t.fee),
      amount: cash ? plain(t.quantity) : t.type === "dividend" ? plain(t.amount) : "",
      fx: t.asset.currency === "THB" ? "" : plain(t.fxRateToThb),
      unit: trade.unit,
      note: t.note ?? "",
    },
  };
}
