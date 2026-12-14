import "server-only";

import Decimal from "decimal.js";
import { cache } from "react";

import type { AssetClass, Currency } from "@/lib/assets/meta";
import { getClassOverrides } from "@/lib/assets/overrides";
import { getCurrentUser } from "@/lib/auth";
import { fetchAllPages } from "@/lib/supabase/paginate";
import { createClient } from "@/lib/supabase/server";
import { listCashAssets, listTransactions } from "@/lib/transactions/data";
import { bangkokToday } from "@/lib/transactions/schema";

import { computeHoldings } from "./holdings";
import { summarize, type PortfolioSummary, type ValuedRow } from "./summary";

/** numeric columns as text: see lib/transactions/data.ts. */
const VALUED =
  "portfolio_id, asset_id, provider_symbol, display_symbol, name, asset_class, currency, quantity::text, " +
  "price::text, price_date, price_is_trade, fx_rate::text, market_value_thb::text";

type ValuedDb = {
  portfolio_id: string;
  asset_id: string;
  provider_symbol: string;
  display_symbol: string;
  name: string;
  asset_class: AssetClass;
  currency: Currency;
  quantity: string;
  price: string | null;
  price_date: string | null;
  price_is_trade: boolean | null;
  fx_rate: string | null;
  market_value_thb: string | null;
};

const toValued = (r: ValuedDb): ValuedRow => ({
  assetId: r.asset_id,
  providerSymbol: r.provider_symbol,
  displaySymbol: r.display_symbol,
  name: r.name,
  assetClass: r.asset_class,
  currency: r.currency,
  quantity: r.quantity,
  price: r.price,
  priceDate: r.price_date,
  priceIsTrade: r.price_is_trade ?? false,
  fxRate: r.fx_rate,
  marketValueThb: r.market_value_thb,
});

/** Holdings valued at the latest close and FX, merged with cost and P/L from the transaction replay. */
export const getPortfolioSummary = cache(async (portfolioId: string): Promise<PortfolioSummary> => {
  await getCurrentUser();
  const supabase = await createClient();
  const [valued, transactions, cash, overrides] = await Promise.all([
    supabase.from("v_holdings_valued").select(VALUED).eq("portfolio_id", portfolioId),
    listTransactions(portfolioId),
    listCashAssets(),
    getClassOverrides(),
  ]);
  if (valued.error) throw new Error(`getPortfolioSummary: ${valued.error.message}`);
  const rows = (valued.data as unknown as ValuedDb[]).map(toValued);
  return summarize(rows, computeHoldings(transactions, cash), bangkokToday(), overrides);
});

export interface SnapshotPoint {
  date: string;
  valueThb: string;
}

/** Daily portfolio value in THB, oldest first. */
export const getSnapshots = cache(async (portfolioId: string): Promise<SnapshotPoint[]> => {
  await getCurrentUser();
  const supabase = await createClient();
  // One row per calendar day since the first trade: past max_rows after ~2.7 years.
  const rows = await fetchAllPages((from, to) =>
    supabase
      .from("portfolio_snapshots")
      .select("date, total_value_thb::text")
      .eq("portfolio_id", portfolioId)
      .order("date", { ascending: true })
      .range(from, to),
  ).catch((err: Error) => {
    throw new Error(`getSnapshots: ${err.message}`);
  });
  return (rows as unknown as { date: string; total_value_thb: string }[]).map((r) => ({
    date: r.date,
    valueThb: r.total_value_thb,
  }));
});

/**
 * Current value of every portfolio the user can see, keyed by portfolio id. A portfolio with
 * holdings that cannot be valued yet (no price or FX) maps to null rather than a partial sum.
 */
export const getPortfolioValues = cache(async (): Promise<Map<string, string | null>> => {
  await getCurrentUser();
  const supabase = await createClient();
  const { data, error } = await supabase.from("v_holdings_valued").select("portfolio_id, market_value_thb::text");
  if (error) throw new Error(`getPortfolioValues: ${error.message}`);
  const totals = new Map<string, Decimal | null>();
  for (const r of data as unknown as { portfolio_id: string; market_value_thb: string | null }[]) {
    const prev = totals.has(r.portfolio_id) ? totals.get(r.portfolio_id)! : new Decimal(0);
    totals.set(r.portfolio_id, prev === null || r.market_value_thb === null ? null : prev.add(r.market_value_thb));
  }
  return new Map([...totals].map(([id, v]) => [id, v?.toString() ?? null]));
});
