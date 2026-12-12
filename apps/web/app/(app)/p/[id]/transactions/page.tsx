import { ArrowLeftRight, TriangleAlert } from "lucide-react";
import type { Metadata } from "next";
import { Suspense } from "react";

import { EmptyState } from "@/components/common/EmptyState";
import { AddTransactionButton } from "@/components/transactions/TransactionDialog";
import { TransactionTable } from "@/components/transactions/TransactionTable";
import { Skeleton } from "@/components/ui/skeleton";
import { getPortfolio } from "@/lib/portfolios/data";
import { getCashWarning, listTransactions } from "@/lib/transactions/data";

export const metadata: Metadata = { title: "รายการซื้อขาย" };

export default function TransactionsPage({ params }: PageProps<"/p/[id]/transactions">) {
  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-6">
      <Suspense fallback={<LedgerSkeleton />}>
        <TransactionsLedger params={params} />
      </Suspense>
    </div>
  );
}

async function TransactionsLedger({ params }: Pick<PageProps<"/p/[id]/transactions">, "params">) {
  const { id } = await params;
  const portfolio = await getPortfolio(id);
  const [rows, cashWarning] = await Promise.all([listTransactions(portfolio.id), getCashWarning(portfolio.id)]);

  return (
    <>
      <header className="flex items-end gap-4">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <p className="truncate type-caption text-muted-foreground">{portfolio.name}</p>
          <h1 className="type-h1">รายการซื้อขาย</h1>
        </div>
        {rows.length > 0 && <AddTransactionButton portfolioId={portfolio.id} />}
      </header>

      {cashWarning && (
        <p
          role="status"
          className="flex items-start gap-2 rounded-md border border-warning-border bg-warning-subtle px-3 py-2 text-sm text-warning"
        >
          <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>
            {cashWarning} ตรวจสอบว่าบันทึกเงินฝากครบหรือยัง ระบบยังคำนวณมูลค่าพอร์ตตามยอดที่บันทึกไว้
          </span>
        </p>
      )}

      {rows.length === 0 ? (
        <EmptyState
          icon={ArrowLeftRight}
          title="ยังไม่มีรายการในพอร์ตนี้"
          description="เริ่มจากบันทึกเงินฝาก แล้วบันทึกรายการซื้อ ระบบจะหักเงินสดและคำนวณมูลค่าพอร์ตเป็นเงินบาทให้"
          action={<AddTransactionButton portfolioId={portfolio.id} />}
        />
      ) : (
        <TransactionTable portfolioId={portfolio.id} rows={rows} />
      )}
    </>
  );
}

function LedgerSkeleton() {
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
