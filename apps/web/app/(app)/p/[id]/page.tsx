import type { Metadata } from "next";
import { Suspense } from "react";

import { PortfolioActions } from "@/components/portfolio/PortfolioActions";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { formatDate } from "@/lib/format";
import { getPortfolio } from "@/lib/portfolios/data";

export const metadata: Metadata = { title: "ภาพรวมพอร์ต" };

export default function PortfolioPage({ params }: PageProps<"/p/[id]">) {
  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-8">
      <Suspense fallback={<HeaderSkeleton />}>
        <PortfolioHeader params={params} />
      </Suspense>
      <HoldingsLedger />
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
      <PortfolioActions portfolio={portfolio} />
    </header>
  );
}

/**
 * Empty state in the shape of what is coming: the holdings ledger with its columns, and one row
 * that says what belongs here. Recording transactions fills it in a later release.
 */
function HoldingsLedger() {
  return (
    <section aria-labelledby="holdings-title" className="flex flex-col gap-3">
      <h2 id="holdings-title" className="type-h2">
        สินทรัพย์ในพอร์ต
      </h2>
      <table className="w-full border-collapse text-sm">
        <thead>
          <tr className="border-b text-left type-label text-muted-foreground">
            <th scope="col" className="h-row pr-4 font-medium">
              สินทรัพย์
            </th>
            <th scope="col" className="h-row pr-4 text-right font-medium">
              มูลค่า (บาท)
            </th>
            <th scope="col" className="h-row text-right font-medium">
              สัดส่วน
            </th>
          </tr>
        </thead>
        <tbody>
          <tr className="border-b border-divider">
            <td colSpan={3} className="py-6">
              <p className="font-medium">ยังไม่มีรายการในพอร์ตนี้</p>
              <p className="max-w-[60ch] text-muted-foreground">
                การบันทึกรายการซื้อขาย เงินฝาก และเงินปันผล จะเปิดให้ใช้งานเร็ว ๆ นี้
                จากนั้นมูลค่าและสัดส่วนสินทรัพย์จะแสดงที่ตารางนี้
              </p>
            </td>
          </tr>
        </tbody>
      </table>
    </section>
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
