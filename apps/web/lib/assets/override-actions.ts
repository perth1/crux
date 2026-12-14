"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { getCurrentUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

import { ASSET_CLASS_LABEL, GROUPABLE_CLASSES } from "./meta";

const Input = z.object({
  assetId: z.uuid(),
  assetClass: z.enum(GROUPABLE_CLASSES),
});

export type RegroupResult = { status: "success"; message: string } | { status: "error"; message: string };

/**
 * Sets which class an asset counts toward in allocation, for every portfolio of the user.
 * Choosing the asset's own catalog class removes the override.
 */
export async function setAllocationClass(assetId: string, assetClass: string): Promise<RegroupResult> {
  const user = await getCurrentUser();
  const parsed = Input.safeParse({ assetId, assetClass });
  if (!parsed.success) return { status: "error", message: "Invalid data" };

  const supabase = await createClient();
  const { data: asset } = await supabase
    .from("assets")
    .select("display_symbol, asset_class")
    .eq("id", parsed.data.assetId)
    .maybeSingle();
  if (!asset || asset.asset_class === "cash") return { status: "error", message: "Asset not found" };

  // Delete, then insert unless the catalog class was chosen. (An upsert would also rewrite user_id
  // and asset_id on conflict, and authenticated users may update asset_class only.)
  const removed = await supabase.from("asset_class_overrides").delete().eq("asset_id", parsed.data.assetId);
  let error = removed.error;
  if (!error && asset.asset_class !== parsed.data.assetClass) {
    ({ error } = await supabase
      .from("asset_class_overrides")
      .insert({ user_id: user.id, asset_id: parsed.data.assetId, asset_class: parsed.data.assetClass }));
  }
  if (error) return { status: "error", message: "Couldn't save. Please try again." };

  revalidatePath("/", "layout");
  return {
    status: "success",
    message: `${asset.display_symbol} now counts as ${ASSET_CLASS_LABEL[parsed.data.assetClass]}`,
  };
}
