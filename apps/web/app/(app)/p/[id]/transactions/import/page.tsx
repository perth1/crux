import type { Metadata } from "next";
import { Suspense } from "react";

import { PageHeader, portfolioCrumbs } from "@/components/layout/PageHeader";
import { ImportCsv } from "@/components/transactions/ImportCsv";
import { Skeleton } from "@/components/ui/skeleton";
import { getPortfolio } from "@/lib/portfolios/data";

export const metadata: Metadata = { title: "Import transactions from CSV" };

export default function ImportPage({ params }: PageProps<"/p/[id]/transactions/import">) {
  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-5">
      <Suspense fallback={<Skeleton className="h-96 w-full" />}>
        <ImportBody params={params} />
      </Suspense>
    </div>
  );
}

async function ImportBody({ params }: Pick<PageProps<"/p/[id]/transactions/import">, "params">) {
  const { id } = await params;
  const portfolio = await getPortfolio(id);
  return (
    <>
      <PageHeader
        crumbs={[...portfolioCrumbs(portfolio), { label: "Transactions", href: `/p/${portfolio.id}/transactions` }]}
        title="Import transactions from CSV"
        description="Bring your history over from a spreadsheet or another app in one go. Every row is checked first, and nothing is saved unless every row is valid."
      />
      <ImportCsv portfolioId={portfolio.id} />
    </>
  );
}
