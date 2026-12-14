import "server-only";

import { z } from "zod";

import { quantErrorMessage } from "@/lib/optimize/schema";

import { quantFetch } from "./index";

const GENERIC = "คำนวณไม่สำเร็จ กรุณาลองใหม่อีกครั้ง";

export type QuantResult<T> = { ok: true; data: T } | { ok: false; message: string };

/** POSTs to a quant endpoint and validates the reply; failures come back as a Thai message. */
export async function callQuant<T>(path: string, body: unknown, schema: z.ZodType<T>): Promise<QuantResult<T>> {
  let res: Response;
  try {
    res = await quantFetch(path, { method: "POST", body: JSON.stringify(body) });
  } catch (err) {
    console.error(`${path}: quant unreachable`, err);
    return { ok: false, message: "บริการคำนวณไม่ตอบสนอง กรุณาลองใหม่อีกครั้ง" };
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
