import { connection, NextResponse, type NextRequest } from "next/server";

import { PortfolioId } from "@/lib/portfolios/schema";
import { createClient } from "@/lib/supabase/server";
import { listTransactions } from "@/lib/transactions/data";
import { cashOn } from "@/lib/transactions/rules";

/**
 * Cash per currency at the end of a date, for the transaction form's "available cash" line.
 * `exclude` leaves out the transaction being edited. RLS limits rows to the caller's portfolios.
 */
export async function GET(request: NextRequest) {
  await connection();
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims?.sub) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const params = request.nextUrl.searchParams;
  const portfolioId = PortfolioId.safeParse(params.get("portfolioId"));
  const date = params.get("date") ?? "";
  if (!portfolioId.success || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return NextResponse.json({ error: "bad request" }, { status: 400 });
  }
  const rows = await listTransactions(portfolioId.data);
  return NextResponse.json(cashOn(rows, date, params.get("exclude") ?? undefined), {
    headers: { "Cache-Control": "private, no-store" },
  });
}
