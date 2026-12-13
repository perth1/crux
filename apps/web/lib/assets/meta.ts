import type { AssetClass, Currency } from "@/lib/portfolio/holdings";

export type { AssetClass, Currency };

/** Fixed order in every table, legend and chart (PLAN.md §8.5). */
export const ASSET_CLASS_ORDER: readonly AssetClass[] = ["th_equity", "us_equity", "bond", "gold", "crypto", "cash"];

export const ASSET_CLASS_LABEL: Record<AssetClass, string> = {
  th_equity: "หุ้นไทย",
  us_equity: "หุ้นสหรัฐ",
  bond: "ตราสารหนี้",
  gold: "ทองคำ",
  crypto: "คริปโต",
  cash: "เงินสด",
};

/** Tailwind classes backed by the --ac-* tokens. */
export const ASSET_CLASS_BG: Record<AssetClass, string> = {
  th_equity: "bg-ac-th-equity",
  us_equity: "bg-ac-us-equity",
  bond: "bg-ac-bond",
  gold: "bg-ac-gold",
  crypto: "bg-ac-crypto",
  cash: "bg-ac-cash",
};

/** The --ac-* tokens as CSS values, for gradients and inline chart styles. */
export const ASSET_CLASS_COLOR: Record<AssetClass, string> = {
  th_equity: "var(--ac-th-equity)",
  us_equity: "var(--ac-us-equity)",
  bond: "var(--ac-bond)",
  gold: "var(--ac-gold)",
  crypto: "var(--ac-crypto)",
  cash: "var(--ac-cash)",
};

/** Classes a holding can be counted toward (cash balances always stay cash). */
export const GROUPABLE_CLASSES = ["th_equity", "us_equity", "bond", "gold", "crypto", "cash"] as const satisfies readonly AssetClass[];

export const CURRENCY_LABEL: Record<Currency, string> = { THB: "บาท", USD: "ดอลลาร์" };

/** Most decimals worth showing for a quantity of this class (at least 2 are always shown). */
export function quantityDecimals(assetClass: AssetClass): number {
  switch (assetClass) {
    case "crypto":
      return 8;
    case "gold":
    case "us_equity":
      return 4;
    default:
      return 2;
  }
}

/** Most decimals worth showing for a unit price of this class. */
export function priceDecimals(assetClass: AssetClass): number {
  return assetClass === "crypto" ? 8 : assetClass === "us_equity" ? 4 : 2;
}
