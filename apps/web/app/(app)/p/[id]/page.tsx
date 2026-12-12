import { ArrowLeftRight } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { PortfolioValueChart } from "@/components/charts/PortfolioValueChart";
import { Disclaimer } from "@/components/common/Disclaimer";
import { EmptyState } from "@/components/common/EmptyState";
import { SignedChange } from "@/components/common/SignedChange";
import { AllocationBar } from "@/components/portfolio/AllocationBar";
import { KpiRow } from "@/components/portfolio/KpiRow";
import { PortfolioActions } from "@/components/portfolio/PortfolioActions";
import { AddTransactionButton } from "@/components/transactions/TransactionDialog";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { ASSET_CLASS_BG } from "@/lib/assets/meta";
import { formatDate, formatNumber, formatPercent } from "@/lib/format";
import { getPortfolioSummary, getSnapshots } from "@/lib/portfolio/data";
import { getPortfolio } from "@/lib/portfolios/data";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "ภาพรวมพอร์ต" };

export default function PortfolioPage({ params }: PageProps<"/p/[id]">) {
  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-8">
      <Suspense fallback={<HeaderSkeleton />}>
        <PortfolioHeader params={params} />
      </Suspense>
      <Suspense fallback={<OverviewSkeleton />}>
        <Overview params={params} />
      </Suspense>
    </div>
  );
}

async function PortfolioHeader({ params }: Pick<PageProps<"/p/[id]">, "params">) {
  const { id } = await params;
  const portfolio = await getPortfolio(id);

  return (
    <header className="flex items-start gap-4">
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex items-center gap-2">
          <h1 className="truncate type-h1">{portfolio.name}</h1>
          {portfolio.isArchived && <Badge variant="secondary">เก็บถาวร</Badge>}
        </div>
        {portfolio.description && <p className="max-w-[65ch] text-muted-foreground">{portfolio.description}</p>}
        <p className="type-caption text-muted-foreground">
          สร้างเมื่อ <span className="num">{formatDate(portfolio.createdAt)}</span>
        </p>
      </div>
      <div className="flex items-center gap-2">
        <AddTransactionButton portfolioId={portfolio.id} variant="outline" />
        <PortfolioActions portfolio={portfolio} />
      </div>
    </header>
  );
}

async function Overview({ params }: Pick<PageProps<"/p/[id]">, "params">) {
  const { id } = await params;
  const portfolio = await getPortfolio(id);
  const [summary, snapshots] = await Promise.all([getPortfolioSummary(portfolio.id), getSnapshots(portfolio.id)]);

  if (summary.holdings.length === 0) {
    return (
      <EmptyState
        icon={ArrowLeftRight}
        title="ยังไม่มีรายการในพอร์ตนี้"
        description="บันทึกเงินฝากและรายการซื้อ แล้วมูลค่าพอร์ต สัดส่วนสินทรัพย์ และกราฟมูลค่าจะแสดงที่หน้านี้"
        action={<AddTransactionButton portfolioId={portfolio.id} />}
      />
    );
  }

  const top = summary.holdings.filter((h) => h.assetClass !== "cash").slice(0, 5);
  const asOf = summary.dataAsOf ? `ราคาปิด ณ ${formatDate(summary.dataAsOf)}` : "ยังไม่มีราคาตลาด";

  return (
    <>
      <KpiRow summary={summary} />
      {summary.unpriced.length > 0 && (
        <p role="status" className="type-caption text-warning">
          ยังไม่มีราคาหรืออัตราแลกเปลี่ยนของ {summary.unpriced.join(", ")} มูลค่าพอร์ตจึงยังไม่รวมรายการเหล่านี้
        </p>
      )}

      <div className="grid gap-8 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <section aria-labelledby="value-title" className="flex flex-col gap-2">
          <div className="flex items-baseline justify-between gap-4">
            <h2 id="value-title" className="type-h2">
              มูลค่าพอร์ต <span className="type-caption font-normal text-muted-foreground">(บาท)</span>
            </h2>
            <p className="type-caption text-muted-foreground num">{asOf}</p>
          </div>
          {snapshots.length >= 2 ? (
            <PortfolioValueChart points={snapshots} />
          ) : (
            <p className="flex h-64 items-center justify-center rounded-md border border-dashed text-center type-caption text-muted-foreground">
              กราฟจะแสดงเมื่อมีข้อมูลอย่างน้อย 2 วัน บันทึกรายการย้อนหลังเพื่อดูมูลค่าในอดีต
            </p>
          )}
        </section>

        <section aria-labelledby="allocation-title" className="flex flex-col gap-3">
          <div className="flex items-baseline justify-between gap-4">
            <h2 id="allocation-title" className="type-h2">
              สัดส่วนสินทรัพย์
            </h2>
            <p className="type-caption text-muted-foreground num">{asOf}</p>
          </div>
          <AllocationBar slices={summary.allocation} />
        </section>
      </div>

      {top.length > 0 && (
        <section aria-labelledby="top-title" className="flex flex-col gap-2">
          <div className="flex items-baseline justify-between gap-4">
            <h2 id="top-title" className="type-h2">
              สินทรัพย์มูลค่าสูงสุด
            </h2>
            <Link href={`/p/${portfolio.id}/holdings`} className="type-caption text-brand hover:underline">
              ดูสินทรัพย์ทั้งหมด
            </Link>
          </div>
          <table className="w-full border-collapse text-sm">
            <caption className="sr-only">สินทรัพย์ 5 อันดับแรกตามมูลค่า</caption>
            <thead>
              <tr className="border-b text-left type-label text-muted-foreground">
                <th scope="col" className="h-row pr-4 font-medium">
                  สินทรัพย์
                </th>
                <th scope="col" className="h-row pr-4 text-right font-medium">
                  มูลค่า (บาท)
                </th>
                <th scope="col" className="hidden h-row pr-4 text-right font-medium sm:table-cell">
                  กำไร/ขาดทุน (บาท)
                </th>
                <th scope="col" className="h-row text-right font-medium">
                  สัดส่วน
                </th>
              </tr>
            </thead>
            <tbody>
              {top.map((h) => (
                <tr key={h.assetId} className="border-b border-divider">
                  <th scope="row" className="h-row pr-4 text-left font-normal">
                    <span className="flex min-w-0 items-center gap-2">
                      <span className={cn("size-2 shrink-0 rounded-[2px]", ASSET_CLASS_BG[h.assetClass])} aria-hidden />
                      <span className="font-medium">{h.displaySymbol}</span>
                      <span className="truncate text-muted-foreground">{h.name}</span>
                    </span>
                  </th>
                  <td className="h-row pr-4 text-right num">{formatNumber(h.valueThb)}</td>
                  <td className="hidden h-row pr-4 text-right sm:table-cell">
                    {h.unrealizedThb !== null && <SignedChange value={h.unrealizedThb} kind="number" />}
                  </td>
                  <td className="h-row text-right num">{formatPercent(h.weight)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      <Disclaimer />
    </>
  );
}

function OverviewSkeleton() {
  return (
    <div className="flex flex-col gap-8" aria-hidden>
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="flex flex-col gap-2">
            <Skeleton className="h-3 w-24" />
            <Skeleton className="h-7 w-36" />
          </div>
        ))}
      </div>
      <Skeleton className="h-64 w-full" />
    </div>
  );
}

function HeaderSkeleton() {
  return (
    <div className="flex flex-col gap-2" aria-hidden>
      <Skeleton className="h-8 w-64" />
      <Skeleton className="h-4 w-96 max-w-full" />
      <Skeleton className="h-4 w-32" />
    </div>
  );
}
