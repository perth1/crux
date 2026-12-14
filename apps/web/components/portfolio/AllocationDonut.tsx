import Decimal from "decimal.js";

import { ASSET_CLASS_BG, ASSET_CLASS_COLOR, ASSET_CLASS_LABEL } from "@/lib/assets/meta";
import { formatCompact, formatPercent, formatTHB } from "@/lib/format";
import type { AllocationSlice } from "@/lib/portfolio/summary";
import { cn } from "@/lib/utils";

/**
 * Allocation by asset class as a ring and a legend, fixed class order and --ac-* colours
 * (PLAN.md §8.5). The ring draws only positive slices; overdrawn cash still appears in the legend
 * with its negative weight. A 1px gap between slices keeps neighbours apart in either mode.
 */
/** conic-gradient stops: each positive slice, ending in a hairline of card colour. */
function ringStops(slices: AllocationSlice[]): string[] {
  const positive = slices.filter((s) => new Decimal(s.valueThb).gt(0));
  const sum = positive.reduce((acc, s) => acc.add(s.valueThb), new Decimal(0));
  const stops: string[] = [];
  let at = new Decimal(0);
  for (const s of positive) {
    const from = at;
    at = at.add(new Decimal(s.valueThb).div(sum).mul(360));
    const gap = Decimal.max(from, at.sub(0.6));
    stops.push(
      `${ASSET_CLASS_COLOR[s.assetClass]} ${from.toFixed(2)}deg ${gap.toFixed(2)}deg, var(--surface-card) ${gap.toFixed(2)}deg ${at.toFixed(2)}deg`,
    );
  }
  return stops;
}

export function AllocationDonut({ slices, totalThb }: { slices: AllocationSlice[]; totalThb: string }) {
  const stops = ringStops(slices);
  return (
    <div className="flex flex-col gap-5 sm:flex-row sm:items-center lg:flex-col lg:items-stretch">
      <div
        className="relative mx-auto grid size-36 shrink-0 place-items-center rounded-full"
        style={{ background: stops.length ? `conic-gradient(${stops.join(", ")})` : "var(--surface-hover)" }}
        aria-hidden
      >
        <div className="absolute inset-3.5 rounded-full bg-surface-card" />
        <div className="relative flex flex-col items-center">
          <span className="type-micro text-muted-foreground">Total value</span>
          <span className="num text-lg font-semibold">{formatCompact(totalThb)}</span>
        </div>
      </div>
      <table className="w-full min-w-0 border-collapse text-sm">
        <caption className="sr-only">Allocation by asset class</caption>
        <tbody>
          {slices.map((s) => (
            <tr key={s.assetClass} className="border-b border-divider last:border-0">
              <th scope="row" className="h-row text-left font-normal">
                <span className="flex items-center gap-2 whitespace-nowrap">
                  <span className={cn("size-2.5 shrink-0 rounded-full", ASSET_CLASS_BG[s.assetClass])} aria-hidden />
                  {ASSET_CLASS_LABEL[s.assetClass]}
                </span>
              </th>
              <td className="h-row pl-3 text-right whitespace-nowrap text-muted-foreground num">{formatTHB(s.valueThb)}</td>
              <td className="h-row w-16 pl-3 text-right font-medium num">{formatPercent(s.weight)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
