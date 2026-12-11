import { Archive } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";

import { NewPortfolioButton } from "@/components/portfolio/NewPortfolioButton";
import { Skeleton } from "@/components/ui/skeleton";
import Decimal from "decimal.js";

import { Disclaimer } from "@/components/common/Disclaimer";
import { formatDate, formatNumber } from "@/lib/format";
import { getPortfolioValues } from "@/lib/portfolio/data";
import { listPortfolios, type PortfolioSummary } from "@/lib/portfolios/data";

export const metadata: Metadata = { title: "ภาพรวมทุกพอร์ต" };

export default function DashboardPage() {
  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-6">
      <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <div className="flex flex-col gap-1">
          <h1 className="type-h1">ภาพรวมทุกพอร์ต</h1>
          <p className="text-muted-foreground">
            พอร์ตทั้งหมดของคุณ มูลค่าเป็นเงินบาทที่ราคาปิดล่าสุด
          </p>
        </div>
        <NewPortfolioButton />
      </header>

      <Suspense fallback={<LedgerSkeleton />}>
        <Portfolios />
      </Suspense>
    </div>
  );
}

async function Portfolios() {
  const [portfolios, values] = await Promise.all([listPortfolios(), getPortfolioValues()]);
  if (portfolios.length === 0) redirect("/onboarding");

  const active = portfolios.filter((p) => !p.isArchived);
  const archived = portfolios.filter((p) => p.isArchived);

  return (
    <>
      {active.length > 0 ? (
        <Ledger portfolios={active} values={values} caption="พอร์ตที่ใช้งานอยู่" showTotal />
      ) : (
        <p className="border-y py-6 text-muted-foreground">
          ไม่มีพอร์ตที่ใช้งานอยู่ สร้างพอร์ตใหม่ หรือนำพอร์ตที่เก็บถาวรกลับมาใช้งาน
        </p>
      )}

      {archived.length > 0 && (
        <details className="group">
          <summary className="inline-flex cursor-pointer items-center gap-1.5 rounded-sm py-1 type-label text-muted-foreground transition-colors duration-(--duration-fast) hover:text-foreground">
            <Archive className="size-3.5" aria-hidden />
            พอร์ตที่เก็บถาวร <span className="num">({archived.length})</span>
          </summary>
          <Ledger portfolios={archived} values={values} caption="พอร์ตที่เก็บถาวร" className="mt-2" />
        </details>
      )}
      <Disclaimer />
    </>
  );
}

/**
 * The portfolio ledger: one row per portfolio, the whole row is the link. Value, weight and drift
 * columns join here as later phases land, which is why this is a table and not a card grid.
 */
function Ledger({
  portfolios,
  values,
  caption,
  showTotal = false,
  className,
}: {
  portfolios: PortfolioSummary[];
  values: Map<string, string | null>;
  caption: string;
  showTotal?: boolean;
  className?: string;
}) {
  const known = portfolios.map((p) => values.get(p.id));
  // A total is only honest when every portfolio has a value (no unpriced holdings).
  const total = known.some((v) => v === null)
    ? null
    : known.reduce<Decimal>((sum, v) => sum.add(v ?? 0), new Decimal(0)).toString();
  return (
    // table-fixed + colgroup: the active and archived ledgers share column edges.
    <table className={`w-full table-fixed border-collapse text-sm ${className ?? ""}`}>
      <caption className="sr-only">{caption}</caption>
      <colgroup>
        <col />
        <col className="hidden md:table-column md:w-2/5" />
        <col className="w-40" />
        <col className="w-32" />
      </colgroup>
      <thead>
        <tr className="border-b text-left type-label text-muted-foreground">
          <th scope="col" className="h-row pr-4 font-medium">
            พอร์ต
          </th>
          <th scope="col" className="hidden h-row pr-4 font-medium md:table-cell">
            คำอธิบาย
          </th>
          <th scope="col" className="h-row pr-4 text-right font-medium whitespace-nowrap">
            มูลค่า (บาท)
          </th>
          <th scope="col" className="h-row text-right font-medium whitespace-nowrap">
            สร้างเมื่อ
          </th>
        </tr>
      </thead>
      <tbody>
        {portfolios.map((portfolio) => (
          <tr
            key={portfolio.id}
            className="relative border-b border-divider transition-colors duration-(--duration-fast) hover:bg-surface-hover"
          >
            <td className="truncate py-2.5 pr-4 align-top">
              {/* The link's ::after covers the row, so the whole row is one click target. */}
              <Link
                href={`/p/${portfolio.id}`}
                className="rounded-sm font-medium text-foreground outline-offset-4 after:absolute after:inset-0"
              >
                {portfolio.name}
              </Link>
              {portfolio.description && (
                <p className="line-clamp-1 text-muted-foreground md:hidden">{portfolio.description}</p>
              )}
            </td>
            <td className="hidden py-2.5 pr-4 align-top text-muted-foreground md:table-cell">
              <span className="line-clamp-1">{portfolio.description ?? "ไม่มีคำอธิบาย"}</span>
            </td>
            <td className="py-2.5 pr-4 text-right align-top whitespace-nowrap num font-medium">
              {values.has(portfolio.id) ? (
                values.get(portfolio.id) === null ? (
                  <span className="font-normal text-muted-foreground">รอราคา</span>
                ) : (
                  formatNumber(values.get(portfolio.id))
                )
              ) : (
                <span className="font-normal text-muted-foreground">ยังไม่มีรายการ</span>
              )}
            </td>
            <td className="py-2.5 text-right align-top whitespace-nowrap text-muted-foreground num">
              {formatDate(portfolio.createdAt)}
            </td>
          </tr>
        ))}
      </tbody>
      {showTotal && portfolios.length > 1 && (
        <tfoot>
          <tr className="border-b">
            <th scope="row" className="py-2.5 pr-4 text-left font-medium">
              รวม
            </th>
            <td className="hidden md:table-cell" />
            <td className="py-2.5 pr-4 text-right whitespace-nowrap num font-semibold">
              {total === null ? <span className="font-normal text-muted-foreground">รอราคา</span> : formatNumber(total)}
            </td>
            <td />
          </tr>
        </tfoot>
      )}
    </table>
  );
}

function LedgerSkeleton() {
  return (
    <div className="flex flex-col" aria-hidden>
      <Skeleton className="mb-2 h-4 w-24" />
      {[0, 1, 2].map((i) => (
        <div key={i} className="flex items-center gap-4 border-b border-divider py-3">
          <Skeleton className="h-4 w-40" />
          <Skeleton className="hidden h-4 flex-1 md:block" />
          <Skeleton className="ml-auto h-4 w-20" />
        </div>
      ))}
    </div>
  );
}
