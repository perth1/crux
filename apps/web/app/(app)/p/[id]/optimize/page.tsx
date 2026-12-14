import { ChartNoAxesCombined } from "lucide-react";
import type { Metadata } from "next";
import { Suspense } from "react";

import { EmptyState } from "@/components/common/EmptyState";
import { PageHeader, portfolioCrumbs } from "@/components/layout/PageHeader";
import { OptimizerWorkbench } from "@/components/optimize/OptimizerWorkbench";
import { Skeleton } from "@/components/ui/skeleton";
import { getScenarios } from "@/lib/optimize/data";
import { buildUniverse } from "@/lib/optimize/request";
import { getPortfolioSummary } from "@/lib/portfolio/data";
import { getPortfolio } from "@/lib/portfolios/data";
import { getProfile } from "@/lib/profile/data";

export const metadata: Metadata = { title: "Optimizer" };

export default function OptimizePage({ params }: PageProps<"/p/[id]/optimize">) {
  return (
    <div className="mx-auto flex max-w-7xl flex-col gap-5">
      <Suspense fallback={<OptimizeSkeleton />}>
        <Optimize params={params} />
      </Suspense>
    </div>
  );
}

async function Optimize({ params }: Pick<PageProps<"/p/[id]/optimize">, "params">) {
  const { id } = await params;
  const portfolio = await getPortfolio(id);
  const [summary, scenarios, profile] = await Promise.all([
    getPortfolioSummary(portfolio.id),
    getScenarios(portfolio.id),
    getProfile(),
  ]);
  const universe = buildUniverse(summary.holdings);
  const risky = universe.assets.filter((a) => a.id !== "cash").length;

  return (
    <>
      <PageHeader
        crumbs={portfolioCrumbs(portfolio)}
        title="Optimizer"
        description={
          <p>
            Mean-variance weights for the assets you hold, from their price history, compared with the current
            portfolio on the efficient frontier
          </p>
        }
      />
      {risky < 1 ? (
        <EmptyState
          icon={ChartNoAxesCombined}
          title="No priced assets to optimize yet"
          description="Record at least one buy, then come back to this page."
        />
      ) : (
        <OptimizerWorkbench
          portfolioId={portfolio.id}
          universe={universe}
          scenarios={scenarios}
          riskFreeRate={profile.riskFreeRate}
        />
      )}
    </>
  );
}

function OptimizeSkeleton() {
  return (
    <div className="flex flex-col gap-4" aria-hidden>
      <Skeleton className="h-4 w-32" />
      <Skeleton className="h-8 w-56" />
      <Skeleton className="h-64 w-full rounded-xl" />
      <Skeleton className="h-40 w-full rounded-xl" />
    </div>
  );
}
