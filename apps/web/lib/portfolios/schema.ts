import { z } from "zod";

/** Shared client/server validation for portfolio forms — mirrors the DB check constraints. */
export const PORTFOLIO_NAME_MAX = 60;
export const PORTFOLIO_DESCRIPTION_MAX = 280;

export const PortfolioInput = z.object({
  name: z
    .string({ error: "กรุณาตั้งชื่อพอร์ต" })
    .trim()
    .min(1, { error: "กรุณาตั้งชื่อพอร์ต" })
    .max(PORTFOLIO_NAME_MAX, { error: `ชื่อพอร์ตยาวได้ไม่เกิน ${PORTFOLIO_NAME_MAX} ตัวอักษร` }),
  description: z
    .string()
    .trim()
    .max(PORTFOLIO_DESCRIPTION_MAX, {
      error: `คำอธิบายยาวได้ไม่เกิน ${PORTFOLIO_DESCRIPTION_MAX} ตัวอักษร`,
    })
    .optional()
    .transform((v) => (v ? v : null)),
});
export type PortfolioInput = z.output<typeof PortfolioInput>;

export const PortfolioId = z.uuid({ error: "ไม่พบพอร์ต" });

export type PortfolioField = keyof PortfolioInput;

/** Result of a portfolio form action, rendered by the form. */
export interface PortfolioFormState {
  status: "idle" | "error" | "success";
  message?: string;
  fieldErrors?: Partial<Record<PortfolioField, string>>;
  /** Echo of the submitted input on error — React resets the form after an action. */
  values?: { name: string; description: string };
}

export function fieldErrorsOf(error: z.ZodError): Partial<Record<PortfolioField, string>> {
  const out: Partial<Record<PortfolioField, string>> = {};
  for (const issue of error.issues) {
    const field = issue.path[0];
    if ((field === "name" || field === "description") && !out[field]) out[field] = issue.message;
  }
  return out;
}
