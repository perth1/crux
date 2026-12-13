"use server";

import { revalidatePath } from "next/cache";

import { ASSET_CLASS_ORDER } from "@/lib/assets/meta";
import { getCurrentUser } from "@/lib/auth";
import { PortfolioId } from "@/lib/portfolios/schema";
import { createClient } from "@/lib/supabase/server";

import { parseTargets, type TargetFormState, type TargetFormValues } from "./schema";

const GENERIC_ERROR = "บันทึกไม่สำเร็จ กรุณาลองใหม่อีกครั้ง";

function submitted(formData: FormData): TargetFormValues {
  const get = (k: string) => String(formData.get(k) ?? "");
  return {
    ...(Object.fromEntries(ASSET_CLASS_ORDER.map((c) => [c, get(c)])) as Omit<TargetFormValues, "band">),
    band: get("band"),
  };
}

/** Replaces the portfolio's class targets and band in one database transaction. */
export async function saveTargets(
  portfolioId: string,
  _prev: TargetFormState,
  formData: FormData,
): Promise<TargetFormState> {
  await getCurrentUser();
  const values = submitted(formData);
  if (!PortfolioId.safeParse(portfolioId).success) return { status: "error", message: GENERIC_ERROR, values };

  const parsed = parseTargets(values);
  if (!parsed.ok) return { status: "error", fieldErrors: parsed.fieldErrors, values };

  const supabase = await createClient();
  const { error } = await supabase.rpc("set_target_allocations", {
    p_portfolio_id: portfolioId,
    p_targets: parsed.data.weights,
    p_band: Number(parsed.data.band), // at most 4 decimals: exact as a JSON number
  });
  if (error) return { status: "error", message: GENERIC_ERROR, values };

  revalidatePath(`/p/${portfolioId}`, "layout");
  return { status: "success" };
}
