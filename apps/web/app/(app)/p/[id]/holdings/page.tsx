import { Wallet } from "lucide-react";
import type { Metadata } from "next";
import { Suspense } from "react";

import { Disclaimer } from "@/components/common/Disclaimer";
import { EmptyState } from "@/components/common/EmptyState";
import { HoldingsTable } from "@/components/holdings/HoldingsTable";
import { AddTransactionButton } from "@/components/transactions/TransactionDialog";
import { Skeleton } from "@/components/ui/skeleton";
import { formatDate, formatTHB } from "@/lib/format";
import { getPortfolioSummary } from "@/lib/portfolio/data";
import { STALE_PRICE_DAYS } from "@/lib/portfolio/summary";
import { getPortfolio } from "@/lib/portfolios/data";

export const metadata: Metadata = { title: "สินทรัพย์ที่ถือ" };

export default function HoldingsPage({ params }: PageProps<"/p/[id]/holdings">) {
  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-6">
      <Suspense fallback={<HoldingsSkeleton />}>
        <Holdings params={params} />
      </Suspense>
    </div>
  );
}

async function Holdings({ params }: Pick<PageProps<"/p/[id]/holdings">, "params">) {
  const { id } = await params;
  const portfolio = await getPortfolio(id);
  const summary = await getPortfolioSummary(portfolio.id);

  return (
    <>
      <header className="flex items-end gap-4">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <p className="truncate type-caption text-muted-foreground">{portfolio.name}</p>
          <h1 className="type-h1">สินทรัพย์ที่ถือ</h1>
          {summary.holdings.length > 0 && (
            <p className="type-caption text-muted-foreground">
              มูลค่ารวม <span className="num font-medium text-foreground">{formatTHB(summary.valueThb)}</span>
              {summary.dataAsOf && (
                <>
                  {" "}
                  ที่ราคาปิดล่าสุด ณ <span className="num">{formatDate(summary.dataAsOf)}</span>
                </>
              )}
            </p>
          )}
        </div>
        <AddTransactionButton portfolioId={portfolio.id} variant="outline" />
      </header>

      {summary.holdings.length === 0 ? (
        <EmptyState
          icon={Wallet}
          title="ยังไม่มีสินทรัพย์ในพอร์ตนี้"
          description="สินทรัพย์จะแสดงที่นี่เมื่อบันทึกรายการซื้อหรือเงินฝาก"
        />
      ) : (
        <>
          <HoldingsTable holdings={summary.holdings} />
          <p className="max-w-[80ch] type-caption text-muted-foreground">
            มูลค่าคิดจากราคาปิดล่าสุดคูณอัตราแลกเปลี่ยนล่าสุด ต้นทุนเฉลี่ยเป็นสกุลเงินของสินทรัพย์และรวมค่าธรรมเนียม
            กำไร/ขาดทุนเทียบกับต้นทุนเป็นเงินบาทตามอัตราแลกเปลี่ยนวันที่ซื้อ ราคาทองคำเป็นราคาประมาณการจากทองคำล่วงหน้า (GC=F)
            คูณอัตราแลกเปลี่ยน ราคาที่เก่ากว่า {STALE_PRICE_DAYS} วันจะมีป้ายกำกับ
          </p>
        </>
      )}
      <Disclaimer />
    </>
  );
}

function HoldingsSkeleton() {
  return (
    <div className="flex flex-col gap-4" aria-hidden>
      <Skeleton className="h-4 w-32" />
      <Skeleton className="h-8 w-56" />
      <div className="flex flex-col gap-2 pt-2">
        {Array.from({ length: 6 }, (_, i) => (
          <Skeleton key={i} className="h-row w-full" />
        ))}
      </div>
    </div>
  );
}
