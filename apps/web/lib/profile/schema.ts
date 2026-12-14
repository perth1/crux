import Decimal from "decimal.js";
import { z } from "zod";

/** Risk-free rate bounds in percent — mirrors the DB check (0 ≤ ratio ≤ 0.2). */
export const RISK_FREE_MAX_PERCENT = 20;
const PERCENT_PATTERN = /^\d{1,2}(\.\d{1,2})?$/;

/** "2.5" → "0.0250": exact decimal conversion, never through float arithmetic. */
export function percentToRatio(percent: string): string {
  return new Decimal(percent).div(100).toFixed(4);
}

/** 0.025 | "0.025" → "2.50" (input default value, always 2 decimals). */
export function ratioToPercent(ratio: number | string): string {
  return new Decimal(ratio).times(100).toFixed(2);
}

export const ProfileInput = z.object({
  displayName: z
    .string()
    .trim()
    .max(60, { error: "Display name can be up to 60 characters" })
    .transform((v) => (v ? v : null)),
  riskFreeRate: z
    .string()
    .trim()
    .regex(PERCENT_PATTERN, { error: "Enter a number with up to 2 decimal places, e.g. 2.25" })
    // Zod 4 still runs refinements after a failed regex — only compare well-formed input.
    .refine((v) => !PERCENT_PATTERN.test(v) || new Decimal(v).lte(RISK_FREE_MAX_PERCENT), {
      error: `The risk-free rate must be between 0.00% and ${RISK_FREE_MAX_PERCENT}.00%`,
    })
    .transform(percentToRatio),
});

export type ProfileField = "displayName" | "riskFreeRate";

export interface ProfileFormState {
  status: "idle" | "error" | "success";
  message?: string;
  fieldErrors?: Partial<Record<ProfileField, string>>;
  /** Echo of the submitted input on error — React resets the form after an action. */
  values?: { displayName: string; riskFreeRate: string };
}
