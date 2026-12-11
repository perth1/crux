import { connection, NextResponse, type NextRequest } from "next/server";

import { searchAssets } from "@/lib/assets/search";
import { createClient } from "@/lib/supabase/server";

/** Asset picker search: catalog first, then the quant provider search (PLAN.md §4.2 BFF). */
export async function GET(request: NextRequest) {
  await connection();
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims?.sub) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const q = request.nextUrl.searchParams.get("q") ?? "";
  try {
    const results = await searchAssets(q);
    return NextResponse.json({ results }, { headers: { "Cache-Control": "private, no-store" } });
  } catch {
    return NextResponse.json({ error: "search failed" }, { status: 502 });
  }
}
