import Decimal from "decimal.js";

import { ASSET_CLASS_LABEL, type AssetClass } from "@/lib/assets/meta";
import { CASH_KEY, type OptimizeAsset } from "@/lib/optimize/schema";

/** One what-if change: a class or a single holding set to a share of the portfolio. */
export interface WeightChange {
  assetClass?: AssetClass;
  symbol?: string;
  /** Percent of the whole portfolio, 0–100. */
  weightPercent: number;
}

export type ReweightResult = { ok: true; assets: OptimizeAsset[] } | { ok: false; message: string };

const ZERO = new Decimal(0);
const CASH_NAMES = new Set(["cash", "เงินสด", "cash-thb", "cash-usd"]);

/**
 * The portfolio after the changes (PLAN.md §7.2 `simulate_allocation_change`): each changed group
 * gets its share, split across its holdings in proportion to their current weights, and every
 * holding left unchanged is scaled pro rata to fill what remains, so the weights still sum to 1.
 * Only holdings already in the portfolio can be weighted (there is no price history for others).
 */
export function reweight(assets: readonly OptimizeAsset[], changes: readonly WeightChange[]): ReweightResult {
  if (changes.length === 0) return { ok: false, message: "ยังไม่ได้ระบุสัดส่วนที่ต้องการเปลี่ยน" };
  const claimed = new Map<string, Decimal>();
  let fixedTotal = ZERO;

  for (const c of changes) {
    const target = new Decimal(c.weightPercent).div(100);
    if (!target.isFinite() || target.lt(0) || target.gt(1)) {
      return { ok: false, message: "สัดส่วนต้องอยู่ระหว่าง 0–100%" };
    }
    let group: OptimizeAsset[];
    let label: string;
    if (c.symbol !== undefined) {
      const s = c.symbol.trim().toUpperCase();
      group = assets.filter((a) =>
        CASH_NAMES.has(c.symbol!.trim().toLowerCase()) ? a.id === CASH_KEY : a.symbol.toUpperCase() === s,
      );
      label = s;
    } else if (c.assetClass !== undefined) {
      group = assets.filter((a) => a.assetClass === c.assetClass);
      label = ASSET_CLASS_LABEL[c.assetClass];
    } else {
      return { ok: false, message: "ระบุกลุ่มสินทรัพย์หรือชื่อย่อหลักทรัพย์" };
    }
    if (group.length === 0) {
      const held = assets.map((a) => a.symbol).join(", ");
      return { ok: false, message: `พอร์ตไม่มี ${label} (จำลองได้เฉพาะสินทรัพย์ที่ถืออยู่: ${held})` };
    }
    if (group.some((a) => claimed.has(a.id))) {
      return { ok: false, message: `${label} ถูกระบุซ้ำในการเปลี่ยนแปลงมากกว่าหนึ่งรายการ` };
    }
    const held = group.reduce((s, a) => s.add(Decimal.max(a.currentWeight, 0)), ZERO);
    for (const a of group) {
      const share = held.gt(0) ? Decimal.max(a.currentWeight, 0).div(held) : new Decimal(1).div(group.length);
      claimed.set(a.id, target.mul(share));
    }
    fixedTotal = fixedTotal.add(target);
  }

  if (fixedTotal.gt(1.0001)) return { ok: false, message: "สัดส่วนที่ระบุรวมกันเกิน 100%" };
  const rest = assets.filter((a) => !claimed.has(a.id));
  const restHeld = rest.reduce((s, a) => s.add(Decimal.max(a.currentWeight, 0)), ZERO);
  const room = Decimal.max(new Decimal(1).sub(fixedTotal), 0);
  if (room.gt(0.0001) && restHeld.lte(0)) {
    return { ok: false, message: "สัดส่วนที่ระบุรวมกันไม่ถึง 100% และไม่มีสินทรัพย์อื่นให้รับส่วนที่เหลือ" };
  }

  const weight = (a: OptimizeAsset): Decimal =>
    claimed.get(a.id) ?? (restHeld.gt(0) ? Decimal.max(a.currentWeight, 0).mul(room).div(restHeld) : ZERO);
  const raw = assets.map(weight);
  const total = raw.reduce((s, w) => s.add(w), ZERO);
  if (total.lte(0)) return { ok: false, message: "สัดส่วนรวมต้องมากกว่า 0%" };
  return {
    ok: true,
    assets: assets.map((a, i) => ({ ...a, currentWeight: raw[i]!.div(total).toDecimalPlaces(8).toNumber() })),
  };
}
