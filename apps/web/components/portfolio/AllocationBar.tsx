import Decimal from "decimal.js";

import { ASSET_CLASS_BG, ASSET_CLASS_LABEL } from "@/lib/assets/meta";
import { formatPercent, formatTHB } from "@/lib/format";
import type { AllocationSlice } from "@/lib/portfolio/summary";
import { cn } from "@/lib/utils";

/**
 * Allocation by asset class, fixed class order and --ac-* colours (PLAN.md §8.5). The bar draws
 * only positive slices; overdrawn cash still appears in the legend with its negative weight.
 */
export function AllocationBar({ slices }: { slices: AllocationSlice[] }) {
  const positive = slices.filter((s) => new Decimal(s.valueThb).gt(0));
  const sum = positive.reduce((acc, s) => acc.add(s.valueThb), new Decimal(0));

  return (
    <div className="flex flex-col gap-3">
      <div className="flex h-3 w-full gap-px overflow-hidden rounded-sm bg-surface" aria-hidden>
        {positive.map((s) => (
          <div
            key={s.assetClass}
            className={cn("h-full", ASSET_CLASS_BG[s.assetClass])}
            style={{ width: `${new Decimal(s.valueThb).div(sum).mul(100).toFixed(3)}%` }}
          />
        ))}
      </div>
      <table className="w-full border-collapse text-sm">
        <caption className="sr-only">สัดส่วนตามประเภทสินทรัพย์</caption>
        <tbody>
          {slices.map((s) => (
            <tr key={s.assetClass} className="border-b border-divider last:border-0">
              <th scope="row" className="h-row text-left font-normal">
                <span className="flex items-center gap-2">
                  <span className={cn("size-2.5 shrink-0 rounded-[2px]", ASSET_CLASS_BG[s.assetClass])} aria-hidden />
                  {ASSET_CLASS_LABEL[s.assetClass]}
                </span>
              </th>
              <td className="h-row num text-right text-muted-foreground">{formatTHB(s.valueThb)}</td>
              <td className="h-row w-20 num text-right font-medium">{formatPercent(s.weight)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
