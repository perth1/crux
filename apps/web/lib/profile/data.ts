import "server-only";

import { getCurrentUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

export interface Profile {
  email: string | null;
  displayName: string | null;
  /** Ratio as stored (e.g. 0.02 = 2.00%). */
  riskFreeRate: number;
}

export async function getProfile(): Promise<Profile> {
  const user = await getCurrentUser();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("profiles")
    .select("display_name, risk_free_rate")
    .eq("id", user.id)
    .single();
  if (error) throw new Error(`getProfile: ${error.message}`);
  return { email: user.email, displayName: data.display_name, riskFreeRate: data.risk_free_rate };
}
