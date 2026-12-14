import Decimal from "decimal.js";

/**
 * Holdings engine (PLAN.md §5.3): replays transactions in trade order to get quantity, weighted
 * average cost, cost basis in THB (FX of each trade day), realized P/L and dividends.
 *
 * Quantities must match the database view v_holdings; the view prices them, this engine adds the
 * order-dependent part SQL is bad at. Every amount is a Decimal — never a float.
 */

/** `bond` exists only as an allocation group chosen by the user (asset_class_overrides). */
export type AssetClass = "th_equity" | "us_equity" | "bond" | "gold" | "crypto" | "cash";
export type TxnType = "buy" | "sell" | "dividend" | "deposit" | "withdraw" | "fee";
export type Currency = "THB" | "USD";

/** A stock split: `numerator` new shares for every `denominator` old ones (10-for-1 = 10 / 1). */
export interface SplitEvent {
  /** Bangkok calendar day the split went ex, YYYY-MM-DD. */
  exDate: string;
  numerator: number;
  denominator: number;
}

export interface EngineAsset {
  id: string;
  assetClass: AssetClass;
  currency: Currency;
  /** Splits of this asset, any order. Absent or empty for assets that never split. */
  splits?: readonly SplitEvent[];
}

export interface EngineTxn {
  id: string;
  type: TxnType;
  asset: EngineAsset;
  /** Decimal strings, as stored. */
  quantity: string;
  price: string;
  fee: string;
  amount: string;
  fxRateToThb: string;
  tradedAt: string;
  createdAt: string;
}

export interface Position {
  assetId: string;
  assetClass: AssetClass;
  currency: Currency;
  quantity: Decimal;
  /** Remaining cost of the position, in the asset's currency (fees included). */
  costNative: Decimal;
  /** Remaining cost in THB at the FX of each buy. */
  costThb: Decimal;
  realizedThb: Decimal;
  dividendsThb: Decimal;
}

export interface Oversell {
  transactionId: string;
  assetId: string;
  tradedAt: string;
  held: Decimal;
  sold: Decimal;
}

/**
 * Cash may dip below zero by less than half a cent: quantity x price is exact to 10+ decimals and
 * can land a hair over a typed amount (prices derived from a slip, gold unit conversion), which
 * rounds to 0.00 and is not a real shortfall.
 */
const CASH_FLOOR = new Decimal("-0.005");

/** A currency's cash balance below zero (by half a cent or more) at the end of a trade day. */
export interface CashShortfall {
  currency: Currency;
  /** Bangkok calendar day, YYYY-MM-DD. */
  date: string;
  /** The (negative) end-of-day balance. */
  balance: Decimal;
}

export interface EngineResult {
  positions: Map<string, Position>;
  /** Net THB put in: deposits minus withdrawals, each at its own FX. */
  netInvestedThb: Decimal;
  realizedThb: Decimal;
  dividendsThb: Decimal;
  oversells: Oversell[];
  /** Every end of day on which a cash balance was negative, oldest first. */
  cashShortfalls: CashShortfall[];
}

const ZERO = new Decimal(0);

/** Trade order: by trade time, then by entry time for trades on the same day. */
export function byTradeOrder(a: EngineTxn, b: EngineTxn): number {
  // Compare instants, not strings: the database sends "…T05:00:00+00:00" while a row built on the
  // server reads "…T12:00:00+07:00" for the same moment.
  return (
    new Date(a.tradedAt).getTime() - new Date(b.tradedAt).getTime() ||
    new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime() ||
    // same millisecond: database timestamps keep microseconds in the string
    a.createdAt.localeCompare(b.createdAt)
  );
}

/**
 * Shares of a buy or sell in today's units: transactions keep the units of their trade date, while
 * prices (Yahoo) are restated after every split. A trade on the ex-date is already in new units.
 * Same conversion and rounding as the database views (stock_splits migration). The cash amount of
 * a trade (quantity × price as entered) never changes.
 */
export function unitsOf(t: Pick<EngineTxn, "quantity" | "tradedAt" | "asset">): Decimal {
  const qty = new Decimal(t.quantity);
  const splits = t.asset.splits;
  if (!splits || splits.length === 0) return qty;
  const day = tradeDay(t.tradedAt);
  let num = new Decimal(1);
  let den = new Decimal(1);
  for (const s of splits) {
    if (s.exDate > day) {
      num = num.mul(s.numerator);
      den = den.mul(s.denominator);
    }
  }
  return num.eq(den) ? qty : qty.mul(num).div(den).toDecimalPlaces(10, Decimal.ROUND_HALF_UP);
}

function cashKey(currency: Currency): string {
  return `cash:${currency}`;
}

const bangkokDay = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok" });
/** Bangkok calendar day of an ISO timestamp, YYYY-MM-DD. */
export const tradeDay = (iso: string) => bangkokDay.format(new Date(iso));

/**
 * @param cashAssets the catalog's CASH-THB / CASH-USD rows, so the implicit cash leg of a buy lands
 *   on the same asset id the database view uses even before any deposit was recorded.
 */
export function computeHoldings(
  transactions: readonly EngineTxn[],
  cashAssets: readonly EngineAsset[] = [],
): EngineResult {
  const positions = new Map<string, Position>();
  const oversells: Oversell[] = [];
  let netInvestedThb = ZERO;
  let realizedThb = ZERO;
  let dividendsThb = ZERO;

  const position = (asset: EngineAsset): Position => {
    let p = positions.get(asset.id);
    if (!p) {
      p = {
        assetId: asset.id,
        assetClass: asset.assetClass,
        currency: asset.currency,
        quantity: ZERO,
        costNative: ZERO,
        costThb: ZERO,
        realizedThb: ZERO,
        dividendsThb: ZERO,
      };
      positions.set(asset.id, p);
    }
    return p;
  };

  // Cash balances keyed by currency; merged into `positions` under the cash asset id once seen.
  const cash = new Map<string, Decimal>();
  const cashAsset = new Map<string, EngineAsset>(cashAssets.map((a) => [cashKey(a.currency), a]));
  const moveCash = (currency: Currency, delta: Decimal) => {
    const key = cashKey(currency);
    cash.set(key, (cash.get(key) ?? ZERO).add(delta));
  };

  // Cash is checked at the end of each trade day, so a deposit and a buy entered on the same day
  // never trip it whatever order they were typed in.
  const cashShortfalls: CashShortfall[] = [];
  const closeDay = (day: string) => {
    for (const [key, balance] of cash) {
      if (balance.lte(CASH_FLOOR)) {
        cashShortfalls.push({ currency: key.slice("cash:".length) as Currency, date: day, balance });
      }
    }
  };

  const ordered = [...transactions].sort(byTradeOrder);
  let day: string | null = null;
  for (const t of ordered) {
    const today = tradeDay(t.tradedAt);
    if (day !== null && today !== day) closeDay(day);
    day = today;

    const qty = new Decimal(t.quantity);
    const price = new Decimal(t.price);
    const fee = new Decimal(t.fee);
    const fx = new Decimal(t.fxRateToThb);

    switch (t.type) {
      case "deposit":
      case "withdraw":
      case "fee": {
        cashAsset.set(cashKey(t.asset.currency), t.asset);
        const sign = t.type === "deposit" ? 1 : -1;
        moveCash(t.asset.currency, qty.mul(sign));
        if (t.type !== "fee") netInvestedThb = netInvestedThb.add(qty.mul(fx).mul(sign));
        break;
      }
      case "buy": {
        const p = position(t.asset);
        const gross = qty.mul(price).add(fee);
        p.quantity = p.quantity.add(unitsOf(t));
        p.costNative = p.costNative.add(gross);
        p.costThb = p.costThb.add(gross.mul(fx));
        moveCash(t.asset.currency, gross.neg());
        break;
      }
      case "sell": {
        const p = position(t.asset);
        const units = unitsOf(t);
        if (units.gt(p.quantity)) {
          oversells.push({
            transactionId: t.id,
            assetId: t.asset.id,
            tradedAt: t.tradedAt,
            held: p.quantity,
            sold: units,
          });
        }
        const share = p.quantity.isZero() ? ZERO : Decimal.min(units.div(p.quantity), 1);
        const costThbOut = p.costThb.mul(share);
        const costNativeOut = p.costNative.mul(share);
        const proceeds = qty.mul(price).sub(fee);
        const gain = proceeds.mul(fx).sub(costThbOut);

        p.quantity = p.quantity.sub(units);
        p.costThb = p.costThb.sub(costThbOut);
        p.costNative = p.costNative.sub(costNativeOut);
        if (p.quantity.lte(0)) {
          p.costThb = ZERO;
          p.costNative = ZERO;
        }
        p.realizedThb = p.realizedThb.add(gain);
        realizedThb = realizedThb.add(gain);
        moveCash(t.asset.currency, proceeds);
        break;
      }
      case "dividend": {
        const p = position(t.asset);
        const net = new Decimal(t.amount).sub(fee);
        p.dividendsThb = p.dividendsThb.add(net.mul(fx));
        dividendsThb = dividendsThb.add(net.mul(fx));
        moveCash(t.asset.currency, net);
        break;
      }
    }
  }

  if (day !== null) closeDay(day);

  for (const [key, balance] of cash) {
    const asset = cashAsset.get(key);
    const currency = key.slice("cash:".length) as Currency;
    const id = asset?.id ?? key; // a buy before any deposit: no cash asset row seen yet
    positions.set(id, {
      assetId: id,
      assetClass: "cash",
      currency,
      quantity: balance,
      costNative: balance,
      costThb: ZERO,
      realizedThb: ZERO,
      dividendsThb: ZERO,
    });
  }

  return { positions, netInvestedThb, realizedThb, dividendsThb, oversells, cashShortfalls };
}

/** Average cost per unit in the asset's currency, or null for an empty position. */
export function averageCost(p: Position): Decimal | null {
  return p.quantity.gt(0) ? p.costNative.div(p.quantity) : null;
}

export interface Quote {
  /** Latest price per unit in the asset's currency (ignored for cash). */
  price: Decimal.Value;
  /** THB per unit of the asset's currency (1 for THB). */
  fxRate: Decimal.Value;
}

/** Market value in THB, or null when the asset has no price yet. */
export function marketValueThb(p: Position, quote: Quote | undefined): Decimal | null {
  if (!quote) return p.assetClass === "cash" && p.currency === "THB" ? p.quantity : null;
  const unit = p.assetClass === "cash" ? new Decimal(1) : new Decimal(quote.price);
  return p.quantity.mul(unit).mul(quote.fxRate);
}

/** Unrealized P/L in THB against the remaining cost basis; null for cash and unpriced assets. */
export function unrealizedThb(p: Position, quote: Quote | undefined): Decimal | null {
  if (p.assetClass === "cash") return null;
  const value = marketValueThb(p, quote);
  return value === null ? null : value.sub(p.costThb);
}
