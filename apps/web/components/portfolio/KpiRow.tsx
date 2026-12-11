import Decimal from "decimal.js";
import type { ReactNode } from "react";

import { SignedChange } from "@/components/common/SignedChange";
import { formatNumber, formatTHB } from "@/lib/format";
import type { PortfolioSummary } from "@/lib/portfolio/summary";

function Stat({ label, value, note }: { label: string; value: ReactNode; note?: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1 py-3 sm:px-5 sm:first:pl-0">
      <dt className="type-label text-muted-foreground">{label}</dt>
      <dd className="type-kpi">{value}</dd>
      {note && <dd className="type-caption text-muted-foreground">{note}</dd>}
    </div>
  );
}

/** Headline numbers of one portfolio, in THB. */
export function KpiRow({ summary }: { summary: PortfolioSummary }) {
  const cost = new Decimal(summary.costThb);
  const unrealizedPct = cost.gt(0) ? new Decimal(summary.unrealizedThb).div(cost).toString() : null;
  return (
    <dl className="grid grid-cols-1 divide-divider border-y sm:grid-cols-2 sm:divide-x lg:grid-cols-4">
      <Stat
        label="มูลค่าพอร์ต (บาท)"
        value={<span className="num">{formatNumber(summary.valueThb)}</span>}
        note="รวมเงินสดทุกสกุล คิดเป็นเงินบาท"
      />
      <Stat
        label="เงินลงทุนสุทธิ (บาท)"
        value={<span className="num">{formatNumber(summary.netInvestedThb)}</span>}
        note="เงินฝากหักเงินถอน"
      />
      <Stat
        label="ผลตอบแทนรวม (บาท)"
        value={<SignedChange value={summary.totalReturnThb} kind="number" />}
        note={
          summary.totalReturnPct === null ? (
            "บันทึกเงินฝากเพื่อคำนวณเป็นร้อยละ"
          ) : (
            <>
              <SignedChange value={summary.totalReturnPct} kind="percent" /> ของเงินลงทุนสุทธิ
            </>
          )
        }
      />
      <Stat
        label="กำไร/ขาดทุนที่ยังไม่รับรู้ (บาท)"
        value={<SignedChange value={summary.unrealizedThb} kind="number" />}
        note={
          <>
            {unrealizedPct !== null && (
              <>
                <SignedChange value={unrealizedPct} kind="percent" /> ของต้นทุน,{" "}
              </>
            )}
            รับรู้แล้ว <span className="num">{formatTHB(summary.realizedThb)}</span>, ปันผล{" "}
            <span className="num">{formatTHB(summary.dividendsThb)}</span>
          </>
        }
      />
    </dl>
  );
}
