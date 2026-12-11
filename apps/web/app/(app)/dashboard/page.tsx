import { Archive, ChevronRight } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";

import { NewPortfolioButton } from "@/components/portfolio/NewPortfolioButton";
import { Skeleton } from "@/components/ui/skeleton";
import { formatDate } from "@/lib/format";
import { listPortfolios, type PortfolioSummary } from "@/lib/portfolios/data";

export const metadata: Metadata = { title: "ภาพรวมทุกพอร์ต" };

export default function DashboardPage() {
  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="type-h1">ภาพรวมทุกพอร์ต</h1>
          <p className="text-muted-foreground">พอร์ตทั้งหมดของคุณ — มูลค่าและสัดส่วนสินทรัพย์จะแสดงเมื่อบันทึกรายการซื้อขาย</p>
        </div>
        <NewPortfolioButton />
      </div>

      <Suspense fallback={<GridSkeleton />}>
        <PortfolioGrid />
      </Suspense>
    </div>
  );
}

async function PortfolioGrid() {
  const portfolios = await listPortfolios();
  if (portfolios.length === 0) redirect("/onboarding");

  const active = portfolios.filter((p) => !p.isArchived);
  const archived = portfolios.filter((p) => p.isArchived);

  return (
    <>
      {active.length > 0 ? (
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {active.map((p) => (
            <PortfolioCard key={p.id} portfolio={p} />
          ))}
        </ul>
      ) : (
        <p className="rounded-lg border border-dashed px-4 py-8 text-center text-muted-foreground">
          ไม่มีพอร์ตที่ใช้งานอยู่ — สร้างพอร์ตใหม่ หรือนำพอร์ตที่เก็บถาวรกลับมาใช้งาน
        </p>
      )}

      {archived.length > 0 && (
        <details className="group flex flex-col gap-3">
          <summary className="flex w-fit cursor-pointer items-center gap-1.5 rounded-sm type-label text-muted-foreground hover:text-foreground">
            <Archive className="size-3.5" aria-hidden />
            พอร์ตที่เก็บถาวร (<span className="num">{archived.length}</span>)
          </summary>
          <ul className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {archived.map((p) => (
              <PortfolioCard key={p.id} portfolio={p} />
            ))}
          </ul>
        </details>
      )}
    </>
  );
}

function PortfolioCard({ portfolio }: { portfolio: PortfolioSummary }) {
  return (
    <li>
      <Link
        href={`/p/${portfolio.id}`}
        className="group/card flex h-full flex-col gap-1 rounded-lg border bg-background p-3 transition-colors duration-(--duration-fast) hover:border-border-strong hover:bg-surface-hover"
      >
        <div className="flex items-center gap-2">
          <h2 className="min-w-0 flex-1 truncate type-h3">{portfolio.name}</h2>
          <ChevronRight
            className="size-4 text-muted-foreground transition-transform group-hover/card:translate-x-0.5"
            aria-hidden
          />
        </div>
        <p className="line-clamp-2 min-h-10 text-muted-foreground">
          {portfolio.description ?? "ไม่มีคำอธิบาย"}
        </p>
        <p className="type-caption text-muted-foreground">สร้างเมื่อ {formatDate(portfolio.createdAt)}</p>
      </Link>
    </li>
  );
}

function GridSkeleton() {
  return (
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
      {[0, 1, 2].map((i) => (
        <Skeleton key={i} className="h-28 rounded-lg" />
      ))}
    </div>
  );
}
