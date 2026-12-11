import "server-only";

import { createServerClient } from "@supabase/ssr";
import { io } from "next/cache";
import { cookies } from "next/headers";

import type { Database } from "./database.types";

/**
 * Server client for Server Components, Server Actions and Route Handlers.
 * Acts as the signed-in user (anon key + session cookie), so RLS is enforced.
 * Never use the service role key here.
 */
export async function createClient() {
  const cookieStore = await cookies();
  // Session data counts as App Shell input under partialPrefetching, so a cookie read alone does
  // not end prerendering. supabase-js reads Date.now() (token expiry) — defer all of it to the
  // request. Auth checks and RLS-scoped data must never be prerendered anyway.
  await io();

  return createServerClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(cookiesToSet) {
          try {
            for (const { name, value, options } of cookiesToSet) {
              cookieStore.set(name, value, options);
            }
          } catch {
            // Called from a Server Component, which cannot set cookies — proxy.ts refreshes the session.
          }
        },
      },
    },
  );
}
