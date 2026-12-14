import { ShieldAlert } from "lucide-react";
import type { Metadata } from "next";
import { Suspense } from "react";

import { EmptyState } from "@/components/common/EmptyState";
import { PageHeader, portfolioCrumbs } from "@/components/layout/PageHeader";
import { RiskWorkbench } from "@/components/risk/RiskWorkbench";
import { Skeleton } from "@/components/ui/skeleton";
import { buildUniverse } from "@/lib/optimize/request";
import { getPortfolioSummary } from "@/lib/portfolio/data";
import { getPortfolio } from "@/lib/portfolios/data";
import { computeRisk } from "@/lib/risk/compute";
import { hasWeight } from "@/lib/risk/request";
import { DEFAULT_RISK_PARAMS } from "@/lib/risk/schema";

export const metadata: Metadata = { title: "Risk" };

export default function RiskPage({ params }: PageProps<"/p/[id]/risk">) {
  return (
    <div className="mx-auto flex max-w-7xl flex-col gap-5">
      <Suspense fallback={<RiskSkeleton />}>
        <Risk params={params} />
      </Suspense>
    </div>
  );
}

async function Risk({ params }: Pick<PageProps<"/p/[id]/risk">, "params">) {
  const { id } = await params;
  const portfolio = await getPortfolio(id);
  const summary = await getPortfolioSummary(portfolio.id);
  const universe = buildUniverse(summary.holdings);
  const held = hasWeight(universe.assets) && universe.assets.some((a) => a.id !== "cash");
  const initial = held ? await computeRisk(portfolio.id, DEFAULT_RISK_PARAMS) : null;

  return (
    <>
      <PageHeader
        crumbs={portfolioCrumbs(portfolio)}
        title="Risk"
        description={
          <p>
            Volatility, max drawdown, VaR and correlations of the portfolio at its current weights, a GARCH volatility
            forecast, and a Monte Carlo simulation of its future value
          </p>
        }
      />
      {initial === null ? (
        <EmptyState
          icon={ShieldAlert}
          title="No priced assets to analyse yet"
          description="Record at least one buy, then come back to this page."
        />
      ) : (
        <RiskWorkbench
          portfolioId={portfolio.id}
          initial={initial}
          initialParams={DEFAULT_RISK_PARAMS}
          totalValueThb={universe.totalValueThb}
          skipped={universe.skipped}
        />
      )}
    </>
  );
}

function RiskSkeleton() {
  return (
    <div className="flex flex-col gap-4" aria-hidden>
      <Skeleton className="h-4 w-32" />
      <Skeleton className="h-8 w-56" />
      <Skeleton className="h-48 w-full rounded-xl" />
      <Skeleton className="h-64 w-full rounded-xl" />
    </div>
  );
}
