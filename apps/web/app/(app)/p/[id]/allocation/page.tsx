import { Target } from "lucide-react";
import type { Metadata } from "next";
import { Suspense } from "react";

import { DriftTable } from "@/components/allocation/DriftTable";
import { RebalanceCalculator } from "@/components/allocation/RebalanceCalculator";
import { TargetButton } from "@/components/allocation/TargetDialog";
import { EmptyState } from "@/components/common/EmptyState";
import { PageHeader, portfolioCrumbs } from "@/components/layout/PageHeader";
import { Badge } from "@/components/ui/badge";
import { Card, CardHeader } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { getTargets } from "@/lib/allocation/data";
import { computeDrift, hasTargets, type HoldingValue } from "@/lib/allocation/rebalance";
import { formatDate, formatPercent } from "@/lib/format";
import { getPortfolioSummary } from "@/lib/portfolio/data";
import { getPortfolio } from "@/lib/portfolios/data";

export const metadata: Metadata = { title: "สัดส่วนการลงทุน" };

export default function AllocationPage({ params }: PageProps<"/p/[id]/allocation">) {
  return (
    <div className="mx-auto flex max-w-7xl flex-col gap-5">
      <Suspense fallback={<AllocationSkeleton />}>
        <Allocation params={params} />
      </Suspense>
    </div>
  );
}

async function Allocation({ params }: Pick<PageProps<"/p/[id]/allocation">, "params">) {
  const { id } = await params;
  const portfolio = await getPortfolio(id);
  const [summary, targets] = await Promise.all([getPortfolioSummary(portfolio.id), getTargets(portfolio.id)]);
  const targeted = hasTargets(targets.weights);

  const holdings: HoldingValue[] = summary.holdings.map((h) => ({
    assetId: h.assetId,
    displaySymbol: h.assetClass === "cash" ? `เงินสด ${h.currency}` : h.displaySymbol,
    name: h.name,
    assetClass: h.allocationClass,
    catalogClass: h.assetClass,
    isCash: h.assetClass === "cash",
    quantity: h.quantity,
    valueThb: h.valueThb,
  }));
  const drift = computeDrift(holdings, targets);
  const outOfBand = drift.filter((r) => r.outOfBand).length;

  return (
    <>
      <PageHeader
        crumbs={portfolioCrumbs(portfolio)}
        title="สัดส่วนการลงทุน"
        description={
          targeted && (
            <p>
              เทียบสัดส่วนจริงกับเป้าหมายที่ตั้งไว้ กรอบเบี่ยงเบน{" "}
              <span className="num font-medium text-foreground">±{formatPercent(targets.band)}</span>
              {summary.dataAsOf && (
                <>
                  {" "}
                  ที่ราคาปิดล่าสุด ณ <span className="num">{formatDate(summary.dataAsOf)}</span>
                </>
              )}
            </p>
          )
        }
        actions={
          <TargetButton
            portfolioId={portfolio.id}
            targets={targets}
            label={targeted ? "แก้ไขเป้าหมาย" : "ตั้งเป้าหมาย"}
            variant={targeted ? "outline" : "default"}
          />
        }
      />

      {!targeted ? (
        <EmptyState
          icon={Target}
          title="ยังไม่ได้ตั้งเป้าหมายสัดส่วน"
          description="ตั้งสัดส่วนที่ต้องการของแต่ละกลุ่มสินทรัพย์ เช่น หุ้นไทย 30% ทองคำ 15% แล้วระบบจะแสดงส่วนต่างจากสัดส่วนจริงและคำนวณยอดที่ต้องปรับให้"
          action={<TargetButton portfolioId={portfolio.id} targets={targets} label="ตั้งเป้าหมาย" />}
        />
      ) : (
        <>
          <Card aria-labelledby="drift-title">
            <CardHeader
              titleId="drift-title"
              title="สัดส่วนจริงเทียบเป้าหมาย"
              description="แถบอยู่กึ่งกลางที่เป้าหมาย ขวาคือสูงกว่า ซ้ายคือต่ำกว่า ช่วงสีเทาคือกรอบที่ยอมรับได้"
              action={
                outOfBand > 0 ? (
                  <Badge variant="warning">
                    เกินกรอบ <span className="num">{outOfBand}</span> กลุ่ม
                  </Badge>
                ) : (
                  <Badge variant="secondary">ทุกกลุ่มอยู่ในกรอบ</Badge>
                )
              }
            />
            <div className="pb-2">
              <DriftTable rows={drift} band={targets.band} />
            </div>
          </Card>

          <Card aria-labelledby="rebalance-title">
            <CardHeader
              titleId="rebalance-title"
              title="คำนวณการปรับสัดส่วน"
              description="ยอดเงินที่ทำให้แต่ละกลุ่มกลับสู่เป้าหมายที่คุณตั้งเอง แบ่งให้สินทรัพย์ในกลุ่มตามมูลค่าที่ถืออยู่"
            />
            <div className="pb-2">
              <RebalanceCalculator holdings={holdings} targets={targets.weights} />
            </div>
          </Card>

          <p className="max-w-[80ch] type-caption text-muted-foreground">
            คำนวณจากราคาปิดล่าสุดและอัตราแลกเปลี่ยนล่าสุด ยังไม่รวมค่าธรรมเนียม ภาษี และขนาดหน่วยซื้อขายขั้นต่ำ
            จำนวนหน่วยเป็นค่าประมาณจากราคาล่าสุด
            {summary.unpriced.length > 0 && (
              <> สินทรัพย์ที่ยังไม่มีราคา ({summary.unpriced.join(", ")}) ไม่ได้นำมาคำนวณ</>
            )}
          </p>
        </>
      )}
    </>
  );
}

function AllocationSkeleton() {
  return (
    <div className="flex flex-col gap-4" aria-hidden>
      <Skeleton className="h-4 w-32" />
      <Skeleton className="h-8 w-56" />
      <Skeleton className="h-72 w-full rounded-xl" />
      <Skeleton className="h-96 w-full rounded-xl" />
    </div>
  );
}
