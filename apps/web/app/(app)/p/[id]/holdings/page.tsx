import { Wallet } from "lucide-react";
import type { Metadata } from "next";
import { Suspense } from "react";

import { EmptyState } from "@/components/common/EmptyState";
import { PageHeader, portfolioCrumbs } from "@/components/layout/PageHeader";
import { HoldingsTable } from "@/components/holdings/HoldingsTable";
import { AddTransactionButton } from "@/components/transactions/TransactionDialog";
import { Skeleton } from "@/components/ui/skeleton";
import { formatDate, formatTHB } from "@/lib/format";
import { getPortfolioSummary } from "@/lib/portfolio/data";
import { STALE_PRICE_DAYS } from "@/lib/portfolio/summary";
import { getPortfolio } from "@/lib/portfolios/data";

export const metadata: Metadata = { title: "Holdings" };

export default function HoldingsPage({ params }: PageProps<"/p/[id]/holdings">) {
  return (
    <div className="mx-auto flex max-w-7xl flex-col gap-5">
      <Suspense fallback={<HoldingsSkeleton />}>
        <Holdings params={params} />
      </Suspense>
    </div>
  );
}

async function Holdings({ params }: Pick<PageProps<"/p/[id]/holdings">, "params">) {
  const { id } = await params;
  const portfolio = await getPortfolio(id);
  const summary = await getPortfolioSummary(portfolio.id);

  return (
    <>
      <PageHeader
        crumbs={portfolioCrumbs(portfolio)}
        title="Holdings"
        description={
          summary.holdings.length > 0 && (
            <p>
              Total value <span className="num font-medium text-foreground">{formatTHB(summary.valueThb)}</span>
              {summary.dataAsOf && (
                <>
                  {" "}
                  at the latest close on <span className="num">{formatDate(summary.dataAsOf)}</span>
                </>
              )}
            </p>
          )
        }
        actions={<AddTransactionButton portfolioId={portfolio.id} />}
      />

      {summary.holdings.length === 0 ? (
        <EmptyState
          icon={Wallet}
          title="No holdings in this portfolio yet"
          description="Holdings appear here once you record a buy or a deposit"
        />
      ) : (
        <>
          <HoldingsTable holdings={summary.holdings} />
          <p className="max-w-[80ch] type-caption text-muted-foreground">
            Value is the latest close times the latest exchange rate. Average cost is in the asset’s currency and includes fees.
            P/L compares with the THB cost at the exchange rate on the purchase date. The gold price is estimated from gold futures (GC=F)
            times the exchange rate. Prices older than {STALE_PRICE_DAYS} days are labelled.
          </p>
        </>
      )}
    </>
  );
}

function HoldingsSkeleton() {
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
