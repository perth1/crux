import "server-only";

/**
 * Server-side client for the Quant service (PLAN.md §4.2).
 * Only the Next.js BFF talks to Quant — the internal key must never reach the browser.
 */
export async function quantFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const baseUrl = process.env.QUANT_URL;
  const key = process.env.QUANT_INTERNAL_KEY?.trim();
  if (!baseUrl || !key) throw new Error("QUANT_URL / QUANT_INTERNAL_KEY are not configured");

  const headers = new Headers(init.headers);
  headers.set("X-Internal-Key", key);
  if (init.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");

  return fetch(new URL(path, baseUrl), {
    ...init,
    headers,
    signal: init.signal ?? AbortSignal.timeout(30_000),
  });
}
