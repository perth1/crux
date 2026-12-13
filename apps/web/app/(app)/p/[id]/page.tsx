import {
  ArrowDownToLine,
  ArrowLeftRight,
  ArrowUpFromLine,
  ChevronRight,
  CircleMinus,
  CirclePlus,
  HandCoins,
  Receipt,
  type LucideIcon,
} from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { PortfolioValueChart } from "@/components/charts/PortfolioValueChart";
import { EmptyState } from "@/components/common/EmptyState";
import { SignedChange } from "@/components/common/SignedChange";
import { PageHeader, ALL_PORTFOLIOS_CRUMB } from "@/components/layout/PageHeader";
import { AllocationDonut } from "@/components/portfolio/AllocationDonut";
import { KpiRow } from "@/components/portfolio/KpiRow";
import { PortfolioActions } from "@/components/portfolio/PortfolioActions";
import { AddTransactionButton } from "@/components/transactions/TransactionDialog";
import { Badge } from "@/components/ui/badge";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { ASSET_CLASS_BG, CURRENCY_LABEL, type AssetClass } from "@/lib/assets/meta";
import { formatDate, formatNumber, formatPercent } from "@/lib/format";
import { getPortfolioSummary, getSnapshots } from "@/lib/portfolio/data";
import { getPortfolio } from "@/lib/portfolios/data";
import { listTransactions } from "@/lib/transactions/data";
import type { TxnType } from "@/lib/portfolio/holdings";
import { isCashType, TXN_TYPE_LABEL } from "@/lib/transactions/schema";
import { cashEffect } from "@/lib/transactions/view";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "ภาพรวมพอร์ต" };

export default function PortfolioPage({ params }: PageProps<"/p/[id]">) {
  return (
    <div className="mx-auto flex max-w-7xl flex-col gap-5">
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
    <PageHeader
      crumbs={[ALL_PORTFOLIOS_CRUMB]}
      title={portfolio.name}
      badge={portfolio.isArchived && <Badge variant="secondary">เก็บถาวร</Badge>}
      description={
        <>
          {portfolio.description && <p className="max-w-[65ch]">{portfolio.description}</p>}
          <p>
            สร้างเมื่อ <span className="num">{formatDate(portfolio.createdAt)}</span>
          </p>
        </>
      }
      actions={
        <>
          <AddTransactionButton portfolioId={portfolio.id} />
          <PortfolioActions portfolio={portfolio} />
        </>
      }
    />
  );
}

async function Overview({ params }: Pick<PageProps<"/p/[id]">, "params">) {
  const { id } = await params;
  const portfolio = await getPortfolio(id);
  const [summary, snapshots, transactions] = await Promise.all([
    getPortfolioSummary(portfolio.id),
    getSnapshots(portfolio.id),
    listTransactions(portfolio.id),
  ]);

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
  const recent = transactions.slice(0, 5);
  const asOf = summary.dataAsOf ? `ราคาปิด ณ ${formatDate(summary.dataAsOf)}` : "ยังไม่มีราคาตลาด";
  const base = `/p/${portfolio.id}`;

  return (
    <>
      <KpiRow summary={summary} />
      {summary.unpriced.length > 0 && (
        <p role="status" className="type-caption text-warning">
          ยังไม่มีราคาหรืออัตราแลกเปลี่ยนของ {summary.unpriced.join(", ")} มูลค่าพอร์ตจึงยังไม่รวมรายการเหล่านี้
        </p>
      )}

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.75fr)_minmax(0,1fr)]">
        <Card aria-labelledby="value-title">
          <CardBody className="flex flex-1 flex-col pt-4">
            {snapshots.length >= 2 ? (
              <PortfolioValueChart points={snapshots} header={<ValueTitle asOf={asOf} />} />
            ) : (
              <div className="flex flex-col gap-3">
                <ValueTitle asOf={asOf} />
                <p className="flex h-64 items-center justify-center rounded-lg border border-dashed text-center type-caption text-muted-foreground">
                  กราฟจะแสดงเมื่อมีข้อมูลอย่างน้อย 2 วัน บันทึกรายการย้อนหลังเพื่อดูมูลค่าในอดีต
                </p>
              </div>
            )}
          </CardBody>
        </Card>

        <Card aria-labelledby="allocation-title">
          <CardHeader
            title="สัดส่วนสินทรัพย์"
            titleId="allocation-title"
            description="ตามประเภทสินทรัพย์ คิดเป็นเงินบาท"
            action={<CardLink href={`${base}/allocation`}>เทียบเป้าหมาย</CardLink>}
          />
          <CardBody>
            <AllocationDonut slices={summary.allocation} totalThb={summary.valueThb} />
          </CardBody>
        </Card>
      </div>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.75fr)_minmax(0,1fr)]">
        {top.length > 0 && (
          <Card aria-labelledby="top-title">
            <CardHeader
              title="สินทรัพย์มูลค่าสูงสุด"
              titleId="top-title"
              description={`${top.length} อันดับแรกตามมูลค่า`}
              action={<CardLink href={`${base}/holdings`}>ดูทั้งหมด</CardLink>}
            />
            <table className="w-full border-collapse text-sm">
              <caption className="sr-only">สินทรัพย์ 5 อันดับแรกตามมูลค่า</caption>
              <thead>
                <tr className="border-y border-divider bg-surface text-left type-label text-muted-foreground">
                  <th scope="col" className="h-row pr-4 pl-5 font-medium">
                    สินทรัพย์
                  </th>
                  <th scope="col" className="h-row pr-4 pl-6 text-right font-medium whitespace-nowrap">
                    มูลค่า (บาท)
                  </th>
                  <th scope="col" className="hidden h-row pr-4 pl-6 text-right font-medium whitespace-nowrap sm:table-cell">
                    กำไร/ขาดทุน (บาท)
                  </th>
                  <th scope="col" className="h-row pr-5 pl-6 text-right font-medium whitespace-nowrap">
                    สัดส่วน
                  </th>
                </tr>
              </thead>
              <tbody>
                {top.map((h) => (
                  <tr key={h.assetId} className="border-b border-divider last:border-0">
                    {/* w-full + max-w-0: this column takes the spare width and truncates the name
                        instead of pushing the number columns off a narrow screen. */}
                    <th scope="row" className="w-full max-w-0 py-2.5 pr-4 pl-5 text-left font-normal">
                      <span className="flex min-w-0 items-center gap-3">
                        <span
                          className="grid h-8 w-14 shrink-0 place-items-center rounded-md bg-surface type-micro font-semibold text-muted-foreground"
                          aria-hidden
                        >
                          <span className={cn("mb-0.5 h-0.5 w-4 rounded-full", ASSET_CLASS_BG[h.allocationClass])} />
                          {ASSET_CLASS_SHORT[h.allocationClass]}
                        </span>
                        <span className="flex min-w-0 flex-col">
                          <span className="font-medium">{h.displaySymbol}</span>
                          <span className="truncate type-caption text-muted-foreground" title={h.name}>
                            {h.name}
                          </span>
                        </span>
                      </span>
                    </th>
                    <td className="pr-4 pl-6 text-right font-medium whitespace-nowrap num">{formatNumber(h.valueThb)}</td>
                    <td className="hidden pr-4 pl-6 text-right whitespace-nowrap sm:table-cell">
                      {h.unrealizedThb !== null && <SignedChange value={h.unrealizedThb} kind="number" />}
                    </td>
                    <td className="pr-5 pl-6 text-right whitespace-nowrap num">{formatPercent(h.weight)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        )}

        <Card aria-labelledby="recent-title" className={cn(top.length === 0 && "lg:col-span-2")}>
          <CardHeader
            title="รายการล่าสุด"
            titleId="recent-title"
            description="ความเคลื่อนไหวของเงินสดในพอร์ต"
            action={<CardLink href={`${base}/transactions`}>ดูทั้งหมด</CardLink>}
          />
          <ul className="flex flex-col border-t border-divider">
            {recent.map((t) => {
              const Icon = TXN_ICON[t.type];
              const cash = isCashType(t.type);
              return (
                <li key={t.id} className="flex items-center gap-3 border-b border-divider px-5 py-2.5 last:border-0">
                  <span className="grid size-8 shrink-0 place-items-center rounded-full bg-surface text-muted-foreground" aria-hidden>
                    <Icon className="size-4" />
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate text-sm font-medium">
                      {TXN_TYPE_LABEL[t.type]} {cash ? CURRENCY_LABEL[t.asset.currency] : t.asset.displaySymbol}
                    </span>
                    <span className="type-caption text-muted-foreground num">{formatDate(t.tradedAt)}</span>
                  </span>
                  <span className="text-right text-sm">
                    <SignedChange value={cashEffect(t).toString()} kind="number" />
                    <span className="block type-caption text-muted-foreground">{CURRENCY_LABEL[t.asset.currency]}</span>
                  </span>
                </li>
              );
            })}
          </ul>
        </Card>
      </div>
    </>
  );
}

function ValueTitle({ asOf }: { asOf: string }) {
  return (
    <div className="flex flex-col gap-0.5">
      <h2 id="value-title" className="type-h3">
        มูลค่าพอร์ต <span className="type-caption font-normal text-muted-foreground">(บาท)</span>
      </h2>
      <p className="type-caption text-muted-foreground num">{asOf}</p>
    </div>
  );
}

function CardLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      className="inline-flex items-center gap-0.5 rounded-sm type-caption font-medium text-brand hover:underline"
    >
      {children}
      <ChevronRight className="size-3.5" aria-hidden />
    </Link>
  );
}

const ASSET_CLASS_SHORT: Record<AssetClass, string> = {
  th_equity: "TH",
  us_equity: "US",
  bond: "BOND",
  gold: "GOLD",
  crypto: "CRYPTO",
  cash: "CASH",
};

const TXN_ICON: Record<TxnType, LucideIcon> = {
  buy: CirclePlus,
  sell: CircleMinus,
  dividend: HandCoins,
  deposit: ArrowDownToLine,
  withdraw: ArrowUpFromLine,
  fee: Receipt,
};

function OverviewSkeleton() {
  return (
    <div className="flex flex-col gap-5" aria-hidden>
      <div className="grid grid-cols-1 gap-px overflow-hidden rounded-xl border bg-surface-card shadow-card sm:grid-cols-2 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="flex flex-col gap-2 px-5 py-4">
            <Skeleton className="h-3 w-24" />
            <Skeleton className="h-7 w-36" />
          </div>
        ))}
      </div>
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.75fr)_minmax(0,1fr)]">
        <div className="h-80 rounded-xl border bg-surface-card p-5 shadow-card">
          <Skeleton className="h-full w-full" />
        </div>
        <div className="h-80 rounded-xl border bg-surface-card p-5 shadow-card">
          <Skeleton className="mx-auto size-36 rounded-full" />
        </div>
      </div>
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
