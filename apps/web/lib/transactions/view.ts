import Decimal from "decimal.js";

import type { PickedAsset } from "@/components/transactions/AssetPicker";
import type { EditableTransaction } from "@/components/transactions/TransactionForm";
import { ozToBahtGold, perOzToPerBahtGold } from "@/lib/portfolio/gold";

import type { TransactionRow } from "./data";
import { isCashType } from "./schema";

/** Calendar day in Bangkok, YYYY-MM-DD. */
export const bangkokDate = (iso: string) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok" }).format(new Date(iso));

const trim = (d: Decimal, places: number) => d.toDecimalPlaces(places).toString();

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

/** Form defaults for editing a stored row. Gold is edited in ounces: the stored unit, no rounding. */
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
  const plain = (v: string) => new Decimal(v).toString();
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
      quantity: cash || t.type === "dividend" ? "" : plain(t.quantity),
      price: cash || t.type === "dividend" ? "" : plain(t.price),
      fee: new Decimal(t.fee).isZero() ? "" : plain(t.fee),
      amount: cash ? plain(t.quantity) : t.type === "dividend" ? plain(t.amount) : "",
      fx: t.asset.currency === "THB" ? "" : plain(t.fxRateToThb),
      unit: "oz",
      note: t.note ?? "",
    },
  };
}
