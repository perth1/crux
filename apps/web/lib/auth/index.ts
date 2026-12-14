import "server-only";

import { redirect } from "next/navigation";
import { cache } from "react";

import { createClient } from "@/lib/supabase/server";

/** Narrow user shape handed to components — never the raw session or tokens. */
export interface CurrentUser {
  id: string;
  email: string | null;
  displayName: string | null;
  /** A demo account (Supabase anonymous sign-in): purged after seven days unless saved. */
  isAnonymous: boolean;
}

/**
 * Data Access Layer entry point. Verifies the session (JWT checked by Supabase) and returns the
 * user, or redirects to /login. Every Server Component, Server Action and Route Handler that
 * touches user data must call this itself — never trust IDs from the client.
 * Reads cookies, so callers must render inside a <Suspense> boundary (cacheComponents).
 */
export const getCurrentUser = cache(async (): Promise<CurrentUser> => {
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getClaims();
  const claims = data?.claims;
  if (error || !claims?.sub) redirect("/login");

  const { data: profile } = await supabase
    .from("profiles")
    .select("display_name")
    .eq("id", claims.sub)
    .maybeSingle();

  return {
    id: claims.sub,
    email: typeof claims.email === "string" ? claims.email : null,
    displayName: profile?.display_name ?? null,
    isAnonymous: claims.is_anonymous === true,
  };
});
