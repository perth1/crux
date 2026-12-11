import { connection } from "next/server";

import { quantFetch } from "@/lib/quant-client";

/**
 * GET /api/health — verifies the three deployed parts can reach each other:
 * web (this handler), Supabase (Auth health) and Quant (public /health + authenticated /v1/ping).
 * Returns 200 when every check passes, 503 otherwise. Never echoes secrets.
 */

interface Check {
  ok: boolean;
  latency_ms: number;
  error?: string;
}

const TIMEOUT_MS = 5_000;

async function timed(fn: () => Promise<void>): Promise<Check> {
  const start = performance.now();
  try {
    await fn();
    return { ok: true, latency_ms: Math.round(performance.now() - start) };
  } catch (e) {
    return {
      ok: false,
      latency_ms: Math.round(performance.now() - start),
      error: e instanceof Error ? e.message : "unknown error",
    };
  }
}

function checkSupabase(): Promise<Check> {
  return timed(async () => {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (!url || !key) throw new Error("Supabase env not configured");
    const res = await fetch(new URL("/auth/v1/health", url), {
      headers: { apikey: key },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) throw new Error(`auth health returned ${res.status}`);
  });
}

function checkQuant(): Promise<Check> {
  return timed(async () => {
    const baseUrl = process.env.QUANT_URL;
    if (!baseUrl) throw new Error("QUANT_URL not configured");

    const health = await fetch(new URL("/health", baseUrl), {
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!health.ok) throw new Error(`/health returned ${health.status}`);

    // Confirms the shared internal key matches on both sides.
    const ping = await quantFetch("/v1/ping", { signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!ping.ok) throw new Error(`/v1/ping returned ${ping.status}`);
  });
}

export async function GET() {
  await connection(); // always run at request time, never prerender

  const [supabase, quant] = await Promise.all([checkSupabase(), checkQuant()]);
  const checks = { web: { ok: true, latency_ms: 0 } satisfies Check, supabase, quant };
  const ok = Object.values(checks).every((c) => c.ok);

  return Response.json(
    { status: ok ? "ok" : "degraded", checks },
    { status: ok ? 200 : 503, headers: { "Cache-Control": "no-store" } },
  );
}
