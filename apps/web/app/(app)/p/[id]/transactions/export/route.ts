import { connection, NextResponse } from "next/server";

import { PortfolioId } from "@/lib/portfolios/schema";
import { createClient } from "@/lib/supabase/server";
import { CSV_TEMPLATE, toTransactionsCsv } from "@/lib/transactions/csv";
import { listTransactions } from "@/lib/transactions/data";
import { bangkokToday } from "@/lib/transactions/schema";

/** GET → the portfolio's transactions as CSV (the import format); ?template=1 → the empty template. */
export async function GET(request: Request, { params }: RouteContext<"/p/[id]/transactions/export">) {
  await connection();
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getClaims();
  if (!auth?.claims?.sub) return new NextResponse("Please sign in", { status: 401 });

  const { id } = await params;
  const template = new URL(request.url).searchParams.get("template") === "1";
  if (template) return csvResponse(CSV_TEMPLATE, "crux-transactions-template.csv");

  const pid = PortfolioId.safeParse(id);
  if (!pid.success) return new NextResponse("Portfolio not found", { status: 404 });
  // RLS: another user's portfolio is simply not found.
  const { data: portfolio } = await supabase.from("portfolios").select("id").eq("id", pid.data).maybeSingle();
  if (!portfolio) return new NextResponse("Portfolio not found", { status: 404 });

  const rows = await listTransactions(pid.data);
  return csvResponse(toTransactionsCsv(rows), `crux-transactions-${bangkokToday()}.csv`);
}

function csvResponse(body: string, filename: string) {
  // BOM: Excel opens UTF-8 (Thai notes) correctly only with it.
  return new NextResponse(`﻿${body}`, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
    },
  });
}
