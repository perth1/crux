import Decimal from "decimal.js";

import { Badge } from "@/components/ui/badge";
import type { DriftRow } from "@/lib/allocation/rebalance";
import { ASSET_CLASS_BG, ASSET_CLASS_LABEL } from "@/lib/assets/meta";
import { formatNumber, formatPercent, formatSignedChange } from "@/lib/format";
import { cn } from "@/lib/utils";

const TH = "h-row px-2 font-medium whitespace-nowrap first:pl-5 last:pr-5";
const TD = "px-2 py-2 whitespace-nowrap first:pl-5 last:pr-5";

/**
 * Actual weight against target per asset class. The bar is centred on the target: it grows right
 * when the class is above target and left when below; the shaded zone is the allowed band.
 */
export function DriftTable({ rows, band }: { rows: DriftRow[]; band: string }) {
  const bandD = new Decimal(band);
  // Half-width of the scale: room for the widest drift, never narrower than twice the band.
  const scale = Decimal.max(bandD.mul(2), ...rows.map((r) => new Decimal(r.drift).abs())).mul(1.1);
  const bandPct = bandD.div(scale).mul(50).toNumber();

  return (
    <div className="relative overflow-x-auto [&_tbody>tr:last-child]:border-b-0">
      <table className="w-full min-w-[720px] border-collapse text-sm">
        <caption className="sr-only">สัดส่วนจริงเทียบเป้าหมายแต่ละกลุ่มสินทรัพย์</caption>
        <thead>
          <tr className="border-y bg-surface text-left type-label text-muted-foreground">
            <th scope="col" className={TH}>
              กลุ่มสินทรัพย์
            </th>
            <th scope="col" className={cn(TH, "text-right")}>
              มูลค่า (บาท)
            </th>
            <th scope="col" className={cn(TH, "text-right")}>
              สัดส่วนจริง
            </th>
            <th scope="col" className={cn(TH, "text-right")}>
              เป้าหมาย
            </th>
            <th scope="col" className={cn(TH, "text-right")}>
              ส่วนต่าง
            </th>
            <th scope="col" className={cn(TH, "w-[28%]")}>
              <span className="sr-only">แผนภาพส่วนต่าง</span>
            </th>
            <th scope="col" className={cn(TH, "text-right")}>
              สถานะ
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const drift = new Decimal(r.drift);
            const width = drift.abs().div(scale).mul(50).toNumber();
            return (
              <tr key={r.assetClass} className="border-b border-divider">
                <th scope="row" className={cn(TD, "text-left font-medium")}>
                  <span className="flex items-center gap-2">
                    <span className={cn("size-2.5 shrink-0 rounded-[3px]", ASSET_CLASS_BG[r.assetClass])} aria-hidden />
                    {ASSET_CLASS_LABEL[r.assetClass]}
                  </span>
                </th>
                <td className={cn(TD, "num text-right")}>{formatNumber(r.valueThb)}</td>
                <td className={cn(TD, "num text-right")}>{formatPercent(r.weight)}</td>
                <td className={cn(TD, "num text-right text-muted-foreground")}>{formatPercent(r.target)}</td>
                <td className={cn(TD, "num text-right font-medium", r.outOfBand && "text-warning")}>
                  {formatSignedChange(r.drift, "percent").text}
                </td>
                <td className={TD} aria-hidden>
                  <div className="relative h-2.5 rounded-full bg-surface-hover">
                    <div
                      className="absolute inset-y-0 bg-border"
                      style={{ left: `${50 - bandPct}%`, width: `${bandPct * 2}%` }}
                    />
                    <div
                      className={cn(
                        "absolute inset-y-0.5 rounded-full",
                        r.outOfBand ? "bg-warning" : "bg-muted-foreground",
                      )}
                      style={drift.gte(0) ? { left: "50%", width: `${width}%` } : { right: "50%", width: `${width}%` }}
                    />
                    <div className="absolute inset-y-[-3px] left-1/2 w-px bg-foreground" />
                  </div>
                </td>
                <td className={cn(TD, "text-right")}>
                  {r.outOfBand ? (
                    <Badge variant="warning">{drift.gt(0) ? "สูงกว่ากรอบ" : "ต่ำกว่ากรอบ"}</Badge>
                  ) : (
                    <span className="type-caption text-muted-foreground">ในกรอบ</span>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
