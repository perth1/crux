import Decimal from "decimal.js";

import { ASSET_CLASS_ORDER, type AssetClass } from "@/lib/assets/meta";

/**
 * Allocation Manager maths (PLAN.md §2.3): drift against the user's own class targets and the
 * amounts that would bring the portfolio back to them. Pure and decimal-only, so the same code runs
 * on the server, in the browser and in tests. Amounts are THB, rounded to satang; weights are ratios.
 */

/** Class → target weight as a ratio string ("0.3"). Classes left out have a target of 0. */
export type TargetWeights = Partial<Record<AssetClass, string>>;

export interface Targets {
  weights: TargetWeights;
  /** Allowed drift either side of a target, as a ratio ("0.05" = ±5 percentage points). */
  band: string;
}

/** What the maths needs from a holding (a subset of HoldingView). */
export interface HoldingValue {
  assetId: string;
  displaySymbol: string;
  name: string;
  /** The class the holding counts toward (HoldingView.allocationClass). */
  assetClass: AssetClass;
  /** The catalog class (units and decimals follow it). */
  catalogClass: AssetClass;
  /** A cash balance: no units to convert to. */
  isCash: boolean;
  quantity: string;
  /** Market value in THB; null when unpriced (left out of every calculation). */
  valueThb: string | null;
}

export interface DriftRow {
  assetClass: AssetClass;
  valueThb: string;
  weight: string;
  target: string;
  /** weight − target (ratio). */
  drift: string;
  outOfBand: boolean;
}

export type RebalanceMode = "full" | "contribution";

export interface AssetTrade {
  assetId: string;
  displaySymbol: string;
  name: string;
  assetClass: AssetClass;
  catalogClass: AssetClass;
  isCash: boolean;
  valueThb: string;
  /** Signed THB: positive adds to the position, negative reduces it. */
  tradeThb: string;
  /** Approximate units at the latest price (signed); null for cash. */
  units: string | null;
}

export interface ClassPlan {
  assetClass: AssetClass;
  valueThb: string;
  target: string;
  tradeThb: string;
  afterWeight: string;
  assets: AssetTrade[];
  /** True when the class has a target but no position to split the amount across. */
  unheld: boolean;
}

export interface RebalancePlan {
  mode: RebalanceMode;
  totalBefore: string;
  totalAfter: string;
  /** Sum of all trades: 0 in full mode, the contribution in contribution mode. */
  netTradeThb: string;
  classes: ClassPlan[];
  /** Largest |weight after − target| across classes. */
  maxDeviation: string;
}

const ZERO = new Decimal(0);
const SATANG = 2;

const roundThb = (d: Decimal) => d.toDecimalPlaces(SATANG, Decimal.ROUND_HALF_UP);

const targetOf = (targets: TargetWeights, c: AssetClass) => new Decimal(targets[c] ?? 0);

export const hasTargets = (targets: TargetWeights) => Object.values(targets).some((w) => w && new Decimal(w).gt(0));

/** Priced value per class, in the fixed class order. */
function classValues(holdings: readonly HoldingValue[]) {
  const byClass = new Map<AssetClass, Decimal>();
  for (const h of holdings) {
    if (h.valueThb === null) continue;
    byClass.set(h.assetClass, (byClass.get(h.assetClass) ?? ZERO).add(h.valueThb));
  }
  return byClass;
}

/** Classes that are either held or targeted, in the fixed order. */
function classesInPlay(byClass: Map<AssetClass, Decimal>, targets: TargetWeights) {
  return ASSET_CLASS_ORDER.filter((c) => byClass.has(c) || targetOf(targets, c).gt(0));
}

export function computeDrift(holdings: readonly HoldingValue[], targets: Targets): DriftRow[] {
  const byClass = classValues(holdings);
  const total = [...byClass.values()].reduce((a, b) => a.add(b), ZERO);
  const band = new Decimal(targets.band);
  return classesInPlay(byClass, targets.weights).map((c) => {
    const value = byClass.get(c) ?? ZERO;
    const weight = total.gt(0) ? value.div(total) : ZERO;
    const target = targetOf(targets.weights, c);
    const drift = weight.sub(target);
    return {
      assetClass: c,
      valueThb: value.toString(),
      weight: weight.toString(),
      target: target.toString(),
      drift: drift.toString(),
      outOfBand: drift.abs().gt(band),
    };
  });
}

/**
 * Rounds each amount to satang and puts the rounding residual on the largest amount, so the
 * rounded amounts still add up to exactly `total`.
 */
function roundToTotal(amounts: Decimal[], total: Decimal): Decimal[] {
  const rounded = amounts.map(roundThb);
  const residual = total.sub(rounded.reduce((a, b) => a.add(b), ZERO));
  if (!residual.isZero() && rounded.length > 0) {
    let largest = 0;
    rounded.forEach((r, i) => {
      if (r.abs().gt(rounded[largest].abs())) largest = i;
    });
    rounded[largest] = rounded[largest].add(residual);
  }
  return rounded;
}

/**
 * Full: every class moves to target × total; buys and sells net to zero.
 * Contribution: only adds new money (no reductions). The money goes to the classes below target
 * after the contribution, in proportion to how far below target each one is; when no class is
 * above target, that lands every class exactly on target.
 */
export function planRebalance(
  holdings: readonly HoldingValue[],
  targets: TargetWeights,
  mode: RebalanceMode,
  contributionThb: string = "0",
): RebalancePlan {
  const byClass = classValues(holdings);
  const before = [...byClass.values()].reduce((a, b) => a.add(b), ZERO);
  const contribution = mode === "contribution" ? Decimal.max(roundThb(new Decimal(contributionThb || 0)), 0) : ZERO;
  const after = before.add(contribution);
  const classes = classesInPlay(byClass, targets);

  let raw: Decimal[];
  if (mode === "full") {
    raw = classes.map((c) => targetOf(targets, c).mul(after).sub(byClass.get(c) ?? ZERO));
  } else {
    const deficits = classes.map((c) =>
      Decimal.max(targetOf(targets, c).mul(after).sub(byClass.get(c) ?? ZERO), 0),
    );
    const totalDeficit = deficits.reduce((a, b) => a.add(b), ZERO);
    raw = totalDeficit.isZero()
      ? classes.map((c) => targetOf(targets, c).mul(contribution))
      : deficits.map((d) => d.mul(contribution).div(totalDeficit));
  }
  const trades = after.gt(0) ? roundToTotal(raw, contribution) : raw.map(() => ZERO);

  let maxDeviation = ZERO;
  const plans = classes.map((c, i): ClassPlan => {
    const value = byClass.get(c) ?? ZERO;
    const trade = trades[i];
    const target = targetOf(targets, c);
    const afterWeight = after.gt(0) ? value.add(trade).div(after) : ZERO;
    maxDeviation = Decimal.max(maxDeviation, afterWeight.sub(target).abs());
    const assets = splitAcrossAssets(
      holdings.filter((h) => h.assetClass === c && h.valueThb !== null),
      trade,
    );
    return {
      assetClass: c,
      valueThb: value.toString(),
      target: target.toString(),
      tradeThb: trade.toString(),
      afterWeight: afterWeight.toString(),
      assets,
      unheld: assets.length === 0 && !trade.isZero(),
    };
  });

  return {
    mode,
    totalBefore: before.toString(),
    totalAfter: after.toString(),
    netTradeThb: trades.reduce((a, b) => a.add(b), ZERO).toString(),
    classes: plans,
    maxDeviation: maxDeviation.toString(),
  };
}

/**
 * Class amount split across its positions in proportion to their value, which keeps the mix inside
 * the class unchanged. Positions with no positive value cannot carry a share.
 */
function splitAcrossAssets(positions: readonly HoldingValue[], trade: Decimal): AssetTrade[] {
  const held = positions.filter((h) => new Decimal(h.valueThb!).gt(0));
  const classValue = held.reduce((a, h) => a.add(h.valueThb!), ZERO);
  if (held.length === 0 || classValue.isZero()) return [];
  const shares = roundToTotal(
    held.map((h) => trade.mul(h.valueThb!).div(classValue)),
    trade,
  );
  return held
    .map((h, i): AssetTrade => {
      const qty = new Decimal(h.quantity);
      const unitValue = qty.gt(0) ? new Decimal(h.valueThb!).div(qty) : null;
      return {
        assetId: h.assetId,
        displaySymbol: h.displaySymbol,
        name: h.name,
        assetClass: h.assetClass,
        catalogClass: h.catalogClass,
        isCash: h.isCash,
        valueThb: h.valueThb!,
        tradeThb: shares[i].toString(),
        units: h.isCash || !unitValue ? null : shares[i].div(unitValue).toString(),
      };
    })
    .sort((a, b) => new Decimal(b.valueThb).cmp(a.valueThb));
}
