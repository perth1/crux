import { connection, NextResponse, type NextRequest } from "next/server";

import { searchCatalog, searchProvider } from "@/lib/assets/search";
import { createClient } from "@/lib/supabase/server";

/**
 * Asset picker search (PLAN.md §4.2 BFF), in two calls so catalog hits show at once:
 * `?q=…` searches the catalog; `?q=…&source=provider` asks Yahoo through quant.
 */
export async function GET(request: NextRequest) {
  await connection();
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims?.sub) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const q = request.nextUrl.searchParams.get("q") ?? "";
  const provider = request.nextUrl.searchParams.get("source") === "provider";
  try {
    const results = provider ? await searchProvider(q) : await searchCatalog(q);
    return NextResponse.json({ results }, { headers: { "Cache-Control": "private, no-store" } });
  } catch {
    return NextResponse.json({ error: "search failed" }, { status: 502 });
  }
}
