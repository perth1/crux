import { ArrowLeftRight } from "lucide-react";
import type { Metadata } from "next";
import { Suspense } from "react";

import { EmptyState } from "@/components/common/EmptyState";
import { PortfolioActions } from "@/components/portfolio/PortfolioActions";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { formatDate } from "@/lib/format";
import { getPortfolio } from "@/lib/portfolios/data";

export const metadata: Metadata = { title: "ภาพรวมพอร์ต" };

export default function PortfolioPage({ params }: PageProps<"/p/[id]">) {
  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-4">
      <Suspense fallback={<Skeleton className="h-14 w-full max-w-lg" />}>
        <PortfolioHeader params={params} />
      </Suspense>
      <EmptyState
        icon={ArrowLeftRight}
        title="ยังไม่มีรายการในพอร์ตนี้"
        description="การบันทึกรายการซื้อขาย เงินฝาก และเงินปันผล จะเปิดให้ใช้งานเร็ว ๆ นี้ จากนั้นมูลค่าและสัดส่วนสินทรัพย์จะแสดงที่หน้านี้"
      />
    </div>
  );
}

async function PortfolioHeader({ params }: Pick<PageProps<"/p/[id]">, "params">) {
  const { id } = await params;
  const portfolio = await getPortfolio(id);

  return (
    <div className="flex items-start gap-3">
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <h1 className="truncate type-h1">{portfolio.name}</h1>
          {portfolio.isArchived && <Badge variant="secondary">เก็บถาวร</Badge>}
        </div>
        <p className="text-muted-foreground">
          {portfolio.description ?? "ไม่มีคำอธิบาย"}
          <span className="type-caption"> · สร้างเมื่อ {formatDate(portfolio.createdAt)}</span>
        </p>
      </div>
      <PortfolioActions portfolio={portfolio} />
    </div>
  );
}
