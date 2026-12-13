import Decimal from "decimal.js";
import { Archive, BriefcaseBusiness, ChevronRight } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";

import { PageHeader } from "@/components/layout/PageHeader";
import { NewPortfolioButton } from "@/components/portfolio/NewPortfolioButton";
import { Skeleton } from "@/components/ui/skeleton";
import { formatDate, formatNumber, formatPercent } from "@/lib/format";
import { getPortfolioValues } from "@/lib/portfolio/data";
import { listPortfolios, type PortfolioSummary } from "@/lib/portfolios/data";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "ภาพรวมทุกพอร์ต" };

export default function DashboardPage() {
  return (
    <div className="mx-auto flex max-w-7xl flex-col gap-5">
      <PageHeader
        title="ภาพรวมทุกพอร์ต"
        description="พอร์ตทั้งหมดของคุณ มูลค่าเป็นเงินบาทที่ราคาปิดล่าสุด"
        actions={<NewPortfolioButton />}
      />
      <Suspense fallback={<CardsSkeleton />}>
        <Portfolios />
      </Suspense>
    </div>
  );
}

/** Sum of the given portfolios' values, or null when any is still unpriced (not an honest total). */
function totalOf(portfolios: PortfolioSummary[], values: Map<string, string | null>): string | null {
  const known = portfolios.map((p) => values.get(p.id));
  if (known.some((v) => v === null)) return null;
  return known.reduce<Decimal>((sum, v) => sum.add(v ?? 0), new Decimal(0)).toString();
}

async function Portfolios() {
  const [portfolios, values] = await Promise.all([listPortfolios(), getPortfolioValues()]);
  if (portfolios.length === 0) redirect("/onboarding");

  const active = portfolios.filter((p) => !p.isArchived);
  const archived = portfolios.filter((p) => p.isArchived);
  const total = totalOf(active, values);

  return (
    <>
      <section
        aria-label="มูลค่ารวม"
        className="flex flex-wrap items-end justify-between gap-x-8 gap-y-2 rounded-xl border bg-surface-card px-5 py-4 shadow-card"
      >
        <div className="flex flex-col gap-1">
          <p className="type-label text-muted-foreground">มูลค่ารวมทุกพอร์ต (บาท)</p>
          <p className="type-kpi">
            {total === null ? <span className="text-muted-foreground">รอราคา</span> : formatNumber(total)}
          </p>
        </div>
        <p className="type-caption text-muted-foreground">
          พอร์ตที่ใช้งานอยู่ <span className="num font-medium text-foreground">{active.length}</span> พอร์ต
          {archived.length > 0 && (
            <>
              , เก็บถาวร <span className="num">{archived.length}</span> พอร์ต
            </>
          )}
        </p>
      </section>

      {active.length > 0 ? (
        <CardGrid portfolios={active} values={values} total={total} label="พอร์ตที่ใช้งานอยู่" withNew />
      ) : (
        <p className="rounded-xl border border-dashed px-5 py-6 text-muted-foreground">
          ไม่มีพอร์ตที่ใช้งานอยู่ สร้างพอร์ตใหม่ หรือนำพอร์ตที่เก็บถาวรกลับมาใช้งาน
        </p>
      )}

      {archived.length > 0 && (
        <details className="group">
          <summary className="inline-flex cursor-pointer items-center gap-1.5 rounded-sm py-1 type-label text-muted-foreground transition-colors duration-(--duration-fast) hover:text-foreground">
            <Archive className="size-3.5" aria-hidden />
            พอร์ตที่เก็บถาวร <span className="num">({archived.length})</span>
          </summary>
          <CardGrid portfolios={archived} values={values} total={null} label="พอร์ตที่เก็บถาวร" className="mt-3" />
        </details>
      )}
    </>
  );
}

/** One card per portfolio; the whole card links to the portfolio's overview. */
function CardGrid({
  portfolios,
  values,
  total,
  label,
  withNew = false,
  className,
}: {
  portfolios: PortfolioSummary[];
  values: Map<string, string | null>;
  /** Total of the active portfolios, for each card's share; null hides the share. */
  total: string | null;
  label: string;
  withNew?: boolean;
  className?: string;
}) {
  return (
    <ul aria-label={label} className={cn("grid gap-4 sm:grid-cols-2 xl:grid-cols-3", className)}>
      {portfolios.map((p) => {
        const value = values.get(p.id);
        const share =
          total !== null && value && new Decimal(total).gt(0) ? new Decimal(value).div(total).toString() : null;
        return (
          <li key={p.id}>
            <Link
              href={`/p/${p.id}`}
              className={cn(
                "group/card flex h-full flex-col gap-4 rounded-xl border bg-surface-card p-5 shadow-card",
                "transition-colors duration-(--duration-fast) hover:border-primary-300",
                p.isArchived && "opacity-80",
              )}
            >
              <div className="flex items-start gap-3">
                <span
                  className="grid size-9 shrink-0 place-items-center rounded-lg bg-primary-subtle text-primary-subtle-foreground"
                  aria-hidden
                >
                  <BriefcaseBusiness className="size-4.5" />
                </span>
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate type-h3" title={p.name}>
                    {p.name}
                  </span>
                  <span className="line-clamp-1 type-caption text-muted-foreground">
                    {p.description ?? "ไม่มีคำอธิบาย"}
                  </span>
                </span>
                <ChevronRight
                  className="size-4 shrink-0 text-muted-foreground transition-transform duration-(--duration-fast) group-hover/card:translate-x-0.5"
                  aria-hidden
                />
              </div>

              <div className="mt-auto flex flex-col gap-1">
                <span className="type-label text-muted-foreground">มูลค่า (บาท)</span>
                <span className="type-kpi-sm">
                  {value === undefined ? (
                    <span className="text-base font-normal text-muted-foreground">ยังไม่มีรายการ</span>
                  ) : value === null ? (
                    <span className="text-base font-normal text-muted-foreground">รอราคา</span>
                  ) : (
                    formatNumber(value)
                  )}
                </span>
              </div>

              <div className="flex flex-col gap-1.5">
                {share !== null && (
                  <div className="h-1.5 overflow-hidden rounded-full bg-surface" aria-hidden>
                    <div
                      className="h-full rounded-full bg-primary"
                      style={{ width: `${new Decimal(share).mul(100).toFixed(2)}%` }}
                    />
                  </div>
                )}
                <div className="flex justify-between gap-3 type-caption text-muted-foreground">
                  <span>
                    {share !== null && (
                      <>
                        <span className="num">{formatPercent(share)}</span> ของทุกพอร์ต
                      </>
                    )}
                  </span>
                  <span>
                    สร้างเมื่อ <span className="num">{formatDate(p.createdAt)}</span>
                  </span>
                </div>
              </div>
            </Link>
          </li>
        );
      })}
      {withNew && (
        <li className="hidden min-h-40 sm:block">
          <NewPortfolioButton
            variant="ghost"
            className="h-full w-full rounded-xl border border-dashed text-muted-foreground hover:border-primary-300 hover:bg-surface-card hover:text-foreground"
          />
        </li>
      )}
    </ul>
  );
}

function CardsSkeleton() {
  return (
    <div className="flex flex-col gap-5" aria-hidden>
      <div className="h-24 rounded-xl border bg-surface-card p-5 shadow-card">
        <Skeleton className="h-3 w-32" />
        <Skeleton className="mt-3 h-8 w-48" />
      </div>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {[0, 1, 2].map((i) => (
          <div key={i} className="flex h-48 flex-col gap-4 rounded-xl border bg-surface-card p-5 shadow-card">
            <Skeleton className="h-9 w-40" />
            <Skeleton className="mt-auto h-7 w-36" />
            <Skeleton className="h-1.5 w-full" />
          </div>
        ))}
      </div>
    </div>
  );
}
