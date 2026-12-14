import { ArrowLeftRight, Download, FileUp, TriangleAlert } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { EmptyState } from "@/components/common/EmptyState";
import { PageHeader, portfolioCrumbs } from "@/components/layout/PageHeader";
import { AddTransactionButton } from "@/components/transactions/TransactionDialog";
import { TransactionTable } from "@/components/transactions/TransactionTable";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { getPortfolio } from "@/lib/portfolios/data";
import { getCashWarning, listTransactions } from "@/lib/transactions/data";

export const metadata: Metadata = { title: "Transactions" };

export default function TransactionsPage({ params }: PageProps<"/p/[id]/transactions">) {
  return (
    <div className="mx-auto flex max-w-7xl flex-col gap-5">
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
      <PageHeader
        crumbs={portfolioCrumbs(portfolio)}
        title="Transactions"
        actions={
          <>
            <Button variant="outline" asChild>
              <Link href={`/p/${portfolio.id}/transactions/import`}>
                <FileUp aria-hidden /> Import CSV
              </Link>
            </Button>
            {rows.length > 0 && (
              <>
                <Button variant="outline" asChild>
                  <a href={`/p/${portfolio.id}/transactions/export`} download>
                    <Download aria-hidden /> Export CSV
                  </a>
                </Button>
                <AddTransactionButton portfolioId={portfolio.id} />
              </>
            )}
          </>
        }
      />

      {cashWarning && (
        <p
          role="status"
          className="flex items-start gap-2 rounded-md border border-warning-border bg-warning-subtle px-3 py-2 text-sm text-warning"
        >
          <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>
            {cashWarning}. Check that all deposits are recorded; the portfolio value still follows what is recorded.
          </span>
        </p>
      )}

      {rows.length === 0 ? (
        <EmptyState
          icon={ArrowLeftRight}
          title="No transactions in this portfolio yet"
          description="Start with a deposit, then record your buys, or import your whole history from a CSV file. Cash is deducted and the portfolio is valued in THB for you."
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
