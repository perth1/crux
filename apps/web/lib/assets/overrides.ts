import "server-only";

import { cache } from "react";

import { getCurrentUser } from "@/lib/auth";
import type { ClassOverrides } from "@/lib/portfolio/summary";
import { createClient } from "@/lib/supabase/server";

/** The signed-in user's allocation groups (asset id → class); RLS returns only their own rows. */
export const getClassOverrides = cache(async (): Promise<ClassOverrides> => {
  await getCurrentUser();
  const supabase = await createClient();
  const { data, error } = await supabase.from("asset_class_overrides").select("asset_id, asset_class");
  if (error) throw new Error(`getClassOverrides: ${error.message}`);
  return new Map(data.map((r) => [r.asset_id, r.asset_class]));
});
