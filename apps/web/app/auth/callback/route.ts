import { NextResponse, type NextRequest } from "next/server";

import { safeNextPath } from "@/lib/auth/redirect";
import { createClient } from "@/lib/supabase/server";

/**
 * OAuth / magic-link landing (PKCE): exchanges the one-time code for a session cookie,
 * then continues to the sanitized `next` path.
 */
export async function GET(request: NextRequest) {
  const { searchParams, origin } = request.nextUrl;
  const code = searchParams.get("code");
  const next = safeNextPath(searchParams.get("next"));

  if (code) {
    const supabase = await createClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) return NextResponse.redirect(new URL(next, origin));
  }

  // Missing/expired code, provider error, or link opened in a different browser (PKCE).
  return NextResponse.redirect(new URL("/login?error=callback", origin));
}
