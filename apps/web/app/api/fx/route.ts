import { connection, NextResponse, type NextRequest } from "next/server";

import { createClient } from "@/lib/supabase/server";

/** THB per USD on a date: the last close on or before it (weekends and holidays carry forward). */
export async function GET(request: NextRequest) {
  await connection();
  const date = request.nextUrl.searchParams.get("date") ?? "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return NextResponse.json({ error: "date" }, { status: 400 });

  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  if (!claims?.claims?.sub) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const { data, error } = await supabase
    .from("fx_daily")
    .select("date, rate::text")
    .eq("pair", "USDTHB")
    .lte("date", date)
    .order("date", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) return NextResponse.json({ error: "fx failed" }, { status: 502 });
  const row = data as { date: string; rate: string } | null;
  return NextResponse.json(row ? { rate: row.rate, date: row.date } : { rate: null, date: null }, {
    headers: { "Cache-Control": "private, max-age=300" },
  });
}
