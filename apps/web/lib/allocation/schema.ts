import Decimal from "decimal.js";

import { ASSET_CLASS_ORDER, type AssetClass } from "@/lib/assets/meta";

/**
 * Target form: one percent per asset class (0–100, at most 2 decimals, summing to exactly 100)
 * and the rebalance band in percent (0.5–50). Shared by the client form and the server action.
 */

export type TargetField = AssetClass | "band";
export type TargetFormValues = Record<TargetField, string>;

export type TargetFormState =
  | { status: "idle" }
  | { status: "success" }
  | {
      status: "error";
      message?: string;
      fieldErrors?: Partial<Record<TargetField | "total", string>>;
      values?: TargetFormValues;
    };

export interface ParsedTargets {
  /** Ratios with at most 4 decimals; only classes with a positive target. */
  weights: { asset_class: AssetClass; weight: string }[];
  band: string;
}

const PERCENT = /^\d{1,3}(\.\d{1,2})?$/;
const HUNDRED = new Decimal(100);

/** "30" → 30, "" → 0; null when not a valid percent. */
function percentOf(raw: string): Decimal | null {
  const s = raw.trim().replaceAll(",", "");
  if (s === "") return new Decimal(0);
  if (!PERCENT.test(s)) return null;
  const d = new Decimal(s);
  return d.lte(HUNDRED) ? d : null;
}

/** Sum of the class percents typed so far (invalid entries count as 0), for the live total. */
export function percentTotal(values: Partial<TargetFormValues>): Decimal {
  return ASSET_CLASS_ORDER.reduce((sum, c) => sum.add(percentOf(values[c] ?? "") ?? 0), new Decimal(0));
}

export function parseTargets(
  values: TargetFormValues,
): { ok: true; data: ParsedTargets } | { ok: false; fieldErrors: NonNullable<Extract<TargetFormState, { status: "error" }>["fieldErrors"]> } {
  const fieldErrors: Partial<Record<TargetField | "total", string>> = {};
  const weights: ParsedTargets["weights"] = [];
  let total = new Decimal(0);

  for (const c of ASSET_CLASS_ORDER) {
    const p = percentOf(values[c]);
    if (p === null) {
      fieldErrors[c] = "Enter 0–100, up to 2 decimals";
      continue;
    }
    total = total.add(p);
    if (p.gt(0)) weights.push({ asset_class: c, weight: p.div(HUNDRED).toString() });
  }

  const band = percentOf(values.band);
  if (band === null || band.lt("0.5") || band.gt(50)) fieldErrors.band = "Enter 0.50–50.00";

  if (Object.keys(fieldErrors).length === 0 && !total.eq(HUNDRED)) {
    fieldErrors.total = `Weights must add up to 100.00% (now ${total.toFixed(2)}%)`;
  }
  if (Object.keys(fieldErrors).length > 0) return { ok: false, fieldErrors };
  return { ok: true, data: { weights, band: band!.div(HUNDRED).toString() } };
}

/** Stored ratios → form percents ("0.3" → "30", "0.0525" → "5.25"). */
export function toPercentInput(ratio: string | undefined): string {
  if (!ratio) return "";
  const p = new Decimal(ratio).mul(HUNDRED);
  return p.isZero() ? "" : p.toDecimalPlaces(2).toString();
}
