import Decimal from "decimal.js";

import { ASSET_CLASS_ORDER, type AssetClass, type Currency } from "@/lib/assets/meta";

import type { EngineResult } from "./holdings";

/** One row of `v_holdings_valued`, numerics as decimal strings. */
export interface ValuedRow {
  assetId: string;
  providerSymbol: string;
  displaySymbol: string;
  name: string;
  assetClass: AssetClass;
  currency: Currency;
  quantity: string;
  price: string | null;
  priceDate: string | null;
  priceIsTrade: boolean;
  fxRate: string | null;
  marketValueThb: string | null;
}

/** A holding ready to render: serializable (strings), so it can cross into client components. */
export interface HoldingView {
  assetId: string;
  displaySymbol: string;
  name: string;
  /** The catalog class: drives units, pricing and cash handling. */
  assetClass: AssetClass;
  /** The class this holding counts toward in allocation (the user's override, else assetClass). */
  allocationClass: AssetClass;
  /** True when allocationClass comes from the user's override. */
  regrouped: boolean;
  currency: Currency;
  quantity: string;
  /** Average cost per unit in the asset's currency; null for cash. */
  averageCost: string | null;
  price: string | null;
  priceDate: string | null;
  priceIsTrade: boolean;
  /** Days between the price date and today; null for cash. */
  priceAgeDays: number | null;
  valueThb: string | null;
  /** Share of total portfolio value; null when the total is not positive. */
  weight: string | null;
  costThb: string | null;
  unrealizedThb: string | null;
  /** Unrealized P/L over cost; null when there is no cost. */
  unrealizedPct: string | null;
}

export interface AllocationSlice {
  assetClass: AssetClass;
  valueThb: string;
  /** Share of total value; may be negative for overdrawn cash. */
  weight: string;
}

export interface PortfolioSummary {
  holdings: HoldingView[];
  allocation: AllocationSlice[];
  valueThb: string;
  netInvestedThb: string;
  /** Value minus net deposits: every gain, realized or not, dividends included. */
  totalReturnThb: string;
  totalReturnPct: string | null;
  costThb: string;
  unrealizedThb: string;
  realizedThb: string;
  dividendsThb: string;
  /** Latest price date among priced holdings (YYYY-MM-DD). */
  dataAsOf: string | null;
  /** Holdings with no market value (no price or no FX yet). */
  unpriced: string[];
}

/** A price older than this many calendar days is flagged as stale. */
export const STALE_PRICE_DAYS = 5;

const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

const ratio = (num: Decimal, den: Decimal) => (den.isZero() ? null : num.div(den).toString());

/** Asset id → the class the user counts it toward (asset_class_overrides). */
export type ClassOverrides = ReadonlyMap<string, AssetClass>;

export function summarize(
  rows: readonly ValuedRow[],
  engine: EngineResult,
  today: string,
  overrides: ClassOverrides = new Map(),
): PortfolioSummary {
  const zero = new Decimal(0);
  let value = zero;
  for (const r of rows) value = value.add(r.marketValueThb ?? 0);

  let cost = zero;
  let unrealized = zero;
  const byClass = new Map<AssetClass, Decimal>();
  const unpriced: string[] = [];
  let dataAsOf: string | null = null;

  const holdings = rows.map((r): HoldingView => {
    const cash = r.assetClass === "cash";
    const override = cash ? undefined : overrides.get(r.assetId);
    const allocationClass = override ?? r.assetClass;
    const position = engine.positions.get(r.assetId);
    const mv = r.marketValueThb === null ? null : new Decimal(r.marketValueThb);
    if (mv) byClass.set(allocationClass, (byClass.get(allocationClass) ?? zero).add(mv));
    else unpriced.push(r.displaySymbol);
    if (!cash && r.priceDate && !r.priceIsTrade && (!dataAsOf || r.priceDate > dataAsOf)) dataAsOf = r.priceDate;

    let costThb: Decimal | null = null;
    let pnl: Decimal | null = null;
    if (!cash && position) {
      costThb = position.costThb;
      cost = cost.add(costThb);
      if (mv) {
        pnl = mv.sub(costThb);
        unrealized = unrealized.add(pnl);
      }
    }
    const qty = new Decimal(r.quantity);
    return {
      assetId: r.assetId,
      displaySymbol: r.displaySymbol,
      name: r.name,
      assetClass: r.assetClass,
      allocationClass,
      regrouped: override !== undefined && override !== r.assetClass,
      currency: r.currency,
      quantity: r.quantity,
      averageCost: !cash && position && !qty.isZero() ? position.costNative.div(qty).toString() : null,
      price: r.price,
      priceDate: r.priceDate,
      priceIsTrade: r.priceIsTrade,
      priceAgeDays: cash || !r.priceDate ? null : daysBetween(r.priceDate, today),
      valueThb: mv?.toString() ?? null,
      weight: mv && value.gt(0) ? mv.div(value).toString() : null,
      costThb: costThb?.toString() ?? null,
      unrealizedThb: pnl?.toString() ?? null,
      unrealizedPct: pnl && costThb ? ratio(pnl, costThb) : null,
    };
  });

  holdings.sort((a, b) => new Decimal(b.valueThb ?? 0).cmp(a.valueThb ?? 0));

  const allocation = ASSET_CLASS_ORDER.filter((c) => byClass.has(c)).map((c) => ({
    assetClass: c,
    valueThb: byClass.get(c)!.toString(),
    weight: value.gt(0) ? byClass.get(c)!.div(value).toString() : "0",
  }));

  const totalReturn = value.sub(engine.netInvestedThb);
  return {
    holdings,
    allocation,
    valueThb: value.toString(),
    netInvestedThb: engine.netInvestedThb.toString(),
    totalReturnThb: totalReturn.toString(),
    totalReturnPct: engine.netInvestedThb.gt(0) ? ratio(totalReturn, engine.netInvestedThb) : null,
    costThb: cost.toString(),
    unrealizedThb: unrealized.toString(),
    realizedThb: engine.realizedThb.toString(),
    dividendsThb: engine.dividendsThb.toString(),
    dataAsOf,
    unpriced,
  };
}
