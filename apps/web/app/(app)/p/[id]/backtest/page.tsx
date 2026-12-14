import { History } from "lucide-react";
import type { Metadata } from "next";
import { Suspense } from "react";

import { BacktestWorkbench } from "@/components/backtest/BacktestWorkbench";
import { EmptyState } from "@/components/common/EmptyState";
import { PageHeader, portfolioCrumbs } from "@/components/layout/PageHeader";
import { Skeleton } from "@/components/ui/skeleton";
import { hasTargets } from "@/lib/allocation/rebalance";
import { computeBacktest, defaultParams, loadBacktestSetup } from "@/lib/backtest/compute";
import { splitTargets } from "@/lib/backtest/request";

export const metadata: Metadata = { title: "Backtest" };

export default function BacktestPage({ params }: PageProps<"/p/[id]/backtest">) {
  return (
    <div className="mx-auto flex max-w-7xl flex-col gap-5">
      <Suspense fallback={<BacktestSkeleton />}>
        <Backtest params={params} />
      </Suspense>
    </div>
  );
}

async function Backtest({ params }: Pick<PageProps<"/p/[id]/backtest">, "params">) {
  const { id } = await params;
  const setup = await loadBacktestSetup(id);
  const { portfolio, universe, targets } = setup;
  const held = universe.assets.some((a) => a.id !== "cash" && a.currentWeight > 0);
  const targetsUsable = hasTargets(targets.weights) && splitTargets(universe.assets, targets.weights) !== null;
  const initialParams = defaultParams(setup);
  const initial = held ? await computeBacktest(setup, initialParams) : null;

  return (
    <>
      <PageHeader
        crumbs={portfolioCrumbs(portfolio)}
        title="Backtest"
        description={
          <p>
            ทดสอบย้อนหลังว่าการปรับพอร์ตกลับสู่สัดส่วนเดิมแต่ละแบบ (ไม่ปรับ, ตามรอบเวลา, เมื่อเบี่ยงเกินกรอบ)
            ให้ผลตอบแทน ความเสี่ยง และค่าธรรมเนียมต่างกันอย่างไร
          </p>
        }
      />
      {initial === null ? (
        <EmptyState
          icon={History}
          title="ยังไม่มีสินทรัพย์ที่มีราคาให้ทดสอบ"
          description="บันทึกรายการซื้อสินทรัพย์อย่างน้อยหนึ่งรายการ แล้วกลับมาที่หน้านี้"
        />
      ) : (
        <BacktestWorkbench
          portfolioId={portfolio.id}
          initial={initial}
          initialParams={initialParams}
          targetsUsable={targetsUsable}
          skipped={universe.skipped}
        />
      )}
    </>
  );
}

function BacktestSkeleton() {
  return (
    <div className="flex flex-col gap-4" aria-hidden>
      <Skeleton className="h-4 w-32" />
      <Skeleton className="h-8 w-56" />
      <Skeleton className="h-40 w-full rounded-xl" />
      <Skeleton className="h-96 w-full rounded-xl" />
    </div>
  );
}
