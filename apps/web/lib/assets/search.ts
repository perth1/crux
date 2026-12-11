import "server-only";

import { z } from "zod";

import type { AssetClass, Currency } from "@/lib/assets/meta";
import { quantFetch } from "@/lib/quant-client";
import { createClient } from "@/lib/supabase/server";

/** One row of the asset picker. `assetId` is null for a provider hit not in the catalog yet. */
export interface AssetHit {
  assetId: string | null;
  providerSymbol: string;
  displaySymbol: string;
  name: string;
  assetClass: AssetClass;
  currency: Currency;
}

const CATALOG_LIMIT = 8;
/** Ask the provider only when the catalog has fewer hits than this. */
const PROVIDER_THRESHOLD = 3;

/** Characters that are safe inside a PostgREST `or=(…ilike…)` filter. */
export function sanitizeQuery(q: string): string {
  return q
    .normalize("NFKC")
    .replace(/[^\p{L}\p{N} .&-]/gu, "")
    .trim()
    .slice(0, 40);
}

const QuantHits = z.object({
  results: z.array(
    z.object({
      provider_symbol: z.string(),
      display_symbol: z.string(),
      name: z.string(),
      asset_class: z.enum(["th_equity", "us_equity", "gold", "crypto", "cash"]),
      currency: z.enum(["THB", "USD"]),
    }),
  ),
});

/** Catalog first (prefix on symbol, substring on name); then the provider for anything missing. */
export async function searchAssets(rawQuery: string): Promise<AssetHit[]> {
  const q = sanitizeQuery(rawQuery);
  if (!q) return [];
  const supabase = await createClient();

  const { data, error } = await supabase
    .from("assets")
    .select("id, provider_symbol, display_symbol, name, asset_class, currency")
    .neq("asset_class", "cash")
    .eq("is_active", true)
    // Quoted values: the query may contain spaces or dots.
    .or(`display_symbol.ilike."${q}*",name.ilike."*${q}*"`)
    .limit(CATALOG_LIMIT * 2);
  if (error) throw new Error(`searchAssets: ${error.message}`);

  const upper = q.toUpperCase();
  const rank = (s: string) => (s === upper ? 0 : s.startsWith(upper) ? 1 : 2);
  const catalog: AssetHit[] = data
    .map((a) => ({
      assetId: a.id,
      providerSymbol: a.provider_symbol,
      displaySymbol: a.display_symbol,
      name: a.name,
      assetClass: a.asset_class,
      currency: a.currency as Currency,
    }))
    .sort((a, b) => rank(a.displaySymbol) - rank(b.displaySymbol) || a.displaySymbol.localeCompare(b.displaySymbol))
    .slice(0, CATALOG_LIMIT);

  if (catalog.length >= PROVIDER_THRESHOLD || q.length < 2) return catalog;

  let external: AssetHit[] = [];
  try {
    const res = await quantFetch("/v1/assets/search", {
      method: "POST",
      body: JSON.stringify({ q, limit: 8 }),
      signal: AbortSignal.timeout(8_000),
    });
    if (res.ok) {
      const parsed = QuantHits.safeParse(await res.json());
      if (parsed.success) {
        external = parsed.data.results.map((r) => ({
          assetId: null,
          providerSymbol: r.provider_symbol,
          displaySymbol: r.display_symbol,
          name: r.name,
          assetClass: r.asset_class,
          currency: r.currency,
        }));
      }
    }
  } catch {
    // Provider search is a convenience: the catalog results still stand.
  }
  if (external.length === 0) return catalog;

  // A provider hit may already be in the catalog under a query the filter above missed.
  const { data: known } = await supabase
    .from("assets")
    .select("id, provider_symbol")
    .in(
      "provider_symbol",
      external.map((e) => e.providerSymbol),
    );
  const knownIds = new Map((known ?? []).map((k) => [k.provider_symbol, k.id]));
  const seen = new Set(catalog.map((c) => c.providerSymbol));
  const merged = [...catalog];
  for (const hit of external) {
    if (seen.has(hit.providerSymbol)) continue;
    seen.add(hit.providerSymbol);
    merged.push({ ...hit, assetId: knownIds.get(hit.providerSymbol) ?? null });
  }
  return merged.slice(0, CATALOG_LIMIT + 4);
}

const Backfilled = z.object({ asset: z.object({ id: z.uuid() }) });

export type EnsureAssetResult = { ok: true; assetId: string } | { ok: false; message: string };

/** Adds a provider symbol to the catalog and backfills its history (quant `/ingest/backfill`). */
export async function ensureAsset(symbol: string): Promise<EnsureAssetResult> {
  try {
    const res = await quantFetch("/ingest/backfill", {
      method: "POST",
      body: JSON.stringify({ symbol }),
      signal: AbortSignal.timeout(60_000),
    });
    if (res.ok) {
      const parsed = Backfilled.safeParse(await res.json());
      if (parsed.success) return { ok: true, assetId: parsed.data.asset.id };
    } else if (res.status === 422) {
      return { ok: false, message: "สินทรัพย์นี้ยังไม่รองรับ (รองรับหุ้นไทย หุ้นสหรัฐ และคริปโตที่ซื้อขายเป็นดอลลาร์)" };
    } else if (res.status === 404) {
      return { ok: false, message: `ไม่พบสัญลักษณ์ ${symbol}` };
    }
  } catch {
    // fall through
  }
  return { ok: false, message: "เพิ่มสินทรัพย์ใหม่ไม่สำเร็จ กรุณาลองใหม่อีกครั้ง" };
}
