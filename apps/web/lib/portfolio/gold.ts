import Decimal from "decimal.js";

/**
 * Thai gold units (PLAN.md §6.5). Gold is stored per troy ounce, priced in THB.
 * 1 baht-weight of 96.5% gold bar = 15.244 g × 0.965 fine / 31.1035 g per troy oz.
 * Prices derived this way are estimates: the Gold Traders Association adds a premium and spread.
 */
export const OZ_PER_BAHT_GOLD = new Decimal("15.244").mul("0.965").div("31.1035");

/** Places stored in numeric(28, 10) columns. */
const STORED_PLACES = 10;

export type GoldUnit = "oz" | "baht";

export const GOLD_UNIT_LABEL: Record<GoldUnit, string> = {
  oz: "troy oz",
  baht: "baht-weight",
};

/** Quantity in the given unit → troy ounces, rounded to the stored precision. */
export function goldQuantityToOz(quantity: Decimal.Value, unit: GoldUnit): Decimal {
  const q = new Decimal(quantity);
  return (unit === "oz" ? q : q.mul(OZ_PER_BAHT_GOLD)).toDecimalPlaces(STORED_PLACES);
}

/** Price per unit → price per troy ounce, rounded to the stored precision. */
export function goldPriceToPerOz(price: Decimal.Value, unit: GoldUnit): Decimal {
  const p = new Decimal(price);
  return (unit === "oz" ? p : p.div(OZ_PER_BAHT_GOLD)).toDecimalPlaces(STORED_PLACES);
}

/** Troy ounces → baht-weight, for display next to the stored quantity. */
export function ozToBahtGold(oz: Decimal.Value): Decimal {
  return new Decimal(oz).div(OZ_PER_BAHT_GOLD);
}

/** Price per troy ounce → price per baht-weight, for display. */
export function perOzToPerBahtGold(price: Decimal.Value): Decimal {
  return new Decimal(price).mul(OZ_PER_BAHT_GOLD);
}
