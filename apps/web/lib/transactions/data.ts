import "server-only";

import { cache } from "react";

import type { AssetClass, Currency } from "@/lib/assets/meta";
import { getCurrentUser } from "@/lib/auth";
import { formatQuantity } from "@/lib/format";
import { computeHoldings, type EngineAsset, type TxnType } from "@/lib/portfolio/holdings";
import { fetchAllPages } from "@/lib/supabase/paginate";
import { createClient } from "@/lib/supabase/server";

import type { LedgerTxn } from "./rules";

export interface AssetRef extends EngineAsset {
  providerSymbol: string;
  displaySymbol: string;
  name: string;
}

export interface TransactionRow extends LedgerTxn {
  portfolioId: string;
  asset: AssetRef;
  note: string | null;
}

/** An asset row with its split history (embedded through splits.asset_id). */
export const ASSET_COLUMNS =
  "id, provider_symbol, display_symbol, name, asset_class, currency, splits(ex_date, numerator, denominator)";

/**
 * numeric columns are read as text: PostgREST would otherwise send them as JSON numbers and
 * numeric(28, 10) values would pass through a float.
 */
const SELECT =
  "id, portfolio_id, type, quantity::text, price::text, fee::text, amount::text, " +
  "fx_rate_to_thb::text, traded_at, created_at, note, is_auto, " +
  `asset:assets!inner(${ASSET_COLUMNS})`;

type AssetDb = {
  id: string;
  provider_symbol: string;
  display_symbol: string;
  name: string;
  asset_class: AssetClass;
  currency: string;
  splits?: { ex_date: string; numerator: number; denominator: number }[] | null;
};

export const toAssetRef = (a: AssetDb): AssetRef => ({
  id: a.id,
  providerSymbol: a.provider_symbol,
  displaySymbol: a.display_symbol,
  name: a.name,
  assetClass: a.asset_class,
  currency: a.currency as Currency,
  ...(a.splits?.length
    ? { splits: a.splits.map((s) => ({ exDate: s.ex_date, numerator: s.numerator, denominator: s.denominator })) }
    : {}),
});

type Row = {
  id: string;
  portfolio_id: string;
  type: TxnType;
  quantity: string;
  price: string;
  fee: string;
  amount: string;
  fx_rate_to_thb: string;
  traded_at: string;
  created_at: string;
  note: string | null;
  is_auto: boolean;
  asset: AssetDb;
};

const toRow = (r: Row): TransactionRow => ({
  id: r.id,
  portfolioId: r.portfolio_id,
  type: r.type,
  quantity: r.quantity,
  price: r.price,
  fee: r.fee,
  amount: r.amount,
  fxRateToThb: r.fx_rate_to_thb,
  tradedAt: r.traded_at,
  createdAt: r.created_at,
  note: r.note,
  isAuto: r.is_auto,
  asset: toAssetRef(r.asset),
});

/** Every transaction of a portfolio, newest first. RLS hides other users' portfolios. */
export const listTransactions = cache(async (portfolioId: string): Promise<TransactionRow[]> => {
  await getCurrentUser();
  const supabase = await createClient();
  const rows = await fetchAllPages((from, to) =>
    supabase
      .from("transactions")
      .select(SELECT)
      .eq("portfolio_id", portfolioId)
      .order("traded_at", { ascending: false })
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .range(from, to),
  ).catch((err: Error) => {
    throw new Error(`listTransactions: ${err.message}`);
  });
  return (rows as unknown as Row[]).map(toRow);
});

/** CASH-THB and CASH-USD from the catalog. */
export const listCashAssets = cache(async (): Promise<AssetRef[]> => {
  await getCurrentUser();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("assets")
    .select("id, provider_symbol, display_symbol, name, asset_class, currency")
    .eq("asset_class", "cash");
  if (error) throw new Error(`listCashAssets: ${error.message}`);
  return data.map(toAssetRef);
});

/** Cash that is negative now. New entries cannot cause this; only data from before the cash check can. */
export async function getCashWarning(portfolioId: string): Promise<string | null> {
  const [rows, cash] = await Promise.all([listTransactions(portfolioId), listCashAssets()]);
  const negative = [...computeHoldings(rows, cash).positions.values()].filter(
    (p) => p.assetClass === "cash" && p.quantity.isNegative(),
  );
  if (negative.length === 0) return null;
  return negative
    .map((p) => `${p.currency} cash is negative by ${formatQuantity(p.quantity.abs().toString(), 2)}`)
    .join(" and ");
}
