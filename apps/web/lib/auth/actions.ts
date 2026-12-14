"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";

import { createClient } from "@/lib/supabase/server";

import { safeNextPath } from "./redirect";

export interface LoginState {
  status: "idle" | "sent" | "error";
  message?: string;
  email?: string;
}

const MagicLinkInput = z.object({
  email: z.email({ error: "Enter a valid email address" }).trim().toLowerCase(),
  next: z.string().optional(),
});

/** Public origin of this request (works on localhost, Vercel previews and production). */
async function requestOrigin(): Promise<string> {
  const h = await headers();
  const origin = h.get("origin");
  if (origin) return origin;
  const host = h.get("x-forwarded-host") ?? h.get("host");
  const proto = h.get("x-forwarded-proto") ?? "https";
  return `${proto}://${host}`;
}

function callbackUrl(origin: string, next: string | undefined): string {
  return `${origin}/auth/callback?next=${encodeURIComponent(safeNextPath(next))}`;
}

export async function sendMagicLink(_prev: LoginState, formData: FormData): Promise<LoginState> {
  const parsed = MagicLinkInput.safeParse({
    email: formData.get("email"),
    next: formData.get("next") ?? undefined,
  });
  if (!parsed.success) {
    return { status: "error", message: parsed.error.issues[0]?.message ?? "Invalid input" };
  }

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithOtp({
    email: parsed.data.email,
    options: { emailRedirectTo: callbackUrl(await requestOrigin(), parsed.data.next) },
  });

  if (error) {
    const message =
      error.status === 429
        ? "Too many link requests. Please wait a moment and try again."
        : "The sign-in link couldn't be sent. Please try again.";
    return { status: "error", message, email: parsed.data.email };
  }
  return { status: "sent", email: parsed.data.email };
}

export async function signInWithGoogle(formData: FormData): Promise<void> {
  const next = formData.get("next");
  const supabase = await createClient();
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: {
      redirectTo: callbackUrl(await requestOrigin(), typeof next === "string" ? next : undefined),
    },
  });
  if (error || !data.url) redirect("/login?error=oauth");
  redirect(data.url);
}

export async function signOut(): Promise<void> {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/login");
}

export interface DemoState {
  status: "idle" | "error";
  message?: string;
}

/**
 * "Try it now": sign the visitor in as an anonymous user (unless already signed in) and open their
 * own sample portfolio, built from real prices (create_demo_portfolio). Anonymous users and their
 * data are deleted after seven days unless they save the account with an email (settings).
 */
export async function startDemo(): Promise<DemoState> {
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getClaims();
  if (!auth?.claims?.sub) {
    const { error } = await supabase.auth.signInAnonymously();
    if (error) {
      return {
        status: "error",
        message:
          error.status === 429
            ? "Too many demo accounts started from this network. Please wait a moment and try again."
            : "The demo account couldn't be started. Please try again, or sign in with email.",
      };
    }
  }
  const { data: portfolioId, error } = await supabase.rpc("create_demo_portfolio");
  if (error || !portfolioId) {
    console.error("create_demo_portfolio failed", error?.message);
    return { status: "error", message: "The sample portfolio couldn't be built. Please try again." };
  }
  redirect(`/p/${portfolioId}`);
}

const SaveAccountInput = z.object({
  email: z.email({ error: "Enter a valid email address" }).trim().toLowerCase(),
});

/**
 * Keep a demo (anonymous) account: attach an email. Supabase sends a confirmation link; once it is
 * opened the same user (and everything in it) becomes a normal account and is no longer purged.
 */
export async function saveDemoAccount(_prev: LoginState, formData: FormData): Promise<LoginState> {
  const parsed = SaveAccountInput.safeParse({ email: formData.get("email") });
  if (!parsed.success) return { status: "error", message: parsed.error.issues[0]?.message ?? "Invalid input" };
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getClaims();
  if (!auth?.claims?.sub || auth.claims.is_anonymous !== true) {
    return { status: "error", message: "This account already has an email." };
  }
  const { error } = await supabase.auth.updateUser(
    { email: parsed.data.email },
    { emailRedirectTo: callbackUrl(await requestOrigin(), "/settings") },
  );
  if (error) {
    const taken = /already|registered|exists/i.test(error.message);
    return {
      status: "error",
      email: parsed.data.email,
      message: taken
        ? "That email already has an account. Sign out and sign in with it instead (demo data is not moved)."
        : error.status === 429
          ? "Too many link requests. Please wait a moment and try again."
          : "The confirmation link couldn't be sent. Please try again.",
    };
  }
  return { status: "sent", email: parsed.data.email };
}
