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
  email: z.email({ error: "รูปแบบอีเมลไม่ถูกต้อง" }).trim().toLowerCase(),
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
    return { status: "error", message: parsed.error.issues[0]?.message ?? "ข้อมูลไม่ถูกต้อง" };
  }

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithOtp({
    email: parsed.data.email,
    options: { emailRedirectTo: callbackUrl(await requestOrigin(), parsed.data.next) },
  });

  if (error) {
    const message =
      error.status === 429
        ? "ขอลิงก์บ่อยเกินไป กรุณารอสักครู่แล้วลองใหม่"
        : "ส่งลิงก์เข้าสู่ระบบไม่สำเร็จ กรุณาลองใหม่อีกครั้ง";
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
