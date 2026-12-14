import "server-only";

import { z } from "zod";

import { quantErrorMessage } from "@/lib/optimize/schema";
import { createClient } from "@/lib/supabase/server";
import { checkQuota, quotaMessage } from "@/lib/usage/quota";

import { quantFetch } from "./index";

const GENERIC = "The calculation failed. Please try again.";

export type QuantResult<T> = { ok: true; data: T } | { ok: false; message: string };

/**
 * POSTs to a quant endpoint for the signed-in user and validates the reply; failures come back as
 * a message for the user. Each call counts against the user's hourly quant quota (PLAN.md §10); when the
 * counter cannot be reached the call goes ahead, so a database hiccup does not block analysis.
 */
export async function callQuant<T>(path: string, body: unknown, schema: z.ZodType<T>): Promise<QuantResult<T>> {
  const quota = await checkQuota(await createClient(), "quant");
  if (quota && !quota.allowed) return { ok: false, message: quotaMessage("quant", quota) };

  let res: Response;
  try {
    res = await quantFetch(path, { method: "POST", body: JSON.stringify(body) });
  } catch (err) {
    console.error(`${path}: quant unreachable`, err);
    return { ok: false, message: "The calculation service is not responding. Please try again." };
  }
  const json: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    const code = z.object({ error: z.object({ code: z.string() }) }).safeParse(json).data?.error.code;
    if (!code || code === "VALIDATION_ERROR") console.error(`${path}: quant rejected`, res.status, json);
    return { ok: false, message: quantErrorMessage(code) };
  }
  const parsed = schema.safeParse(json);
  if (!parsed.success) {
    console.error(`${path}: unexpected quant response`, parsed.error.issues.slice(0, 3));
    return { ok: false, message: GENERIC };
  }
  return { ok: true, data: parsed.data };
}
