import { Target } from "lucide-react";
import type { Metadata } from "next";
import { Suspense } from "react";

import { DriftTable } from "@/components/allocation/DriftTable";
import { RebalanceCalculator } from "@/components/allocation/RebalanceCalculator";
import { TargetButton } from "@/components/allocation/TargetDialog";
import { EmptyState } from "@/components/common/EmptyState";
import { PageHeader, portfolioCrumbs } from "@/components/layout/PageHeader";
import { Badge } from "@/components/ui/badge";
import { Card, CardHeader } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { getTargets } from "@/lib/allocation/data";
import { computeDrift, hasTargets, type HoldingValue } from "@/lib/allocation/rebalance";
import { formatDate, formatPercent } from "@/lib/format";
import { getPortfolioSummary } from "@/lib/portfolio/data";
import { getPortfolio } from "@/lib/portfolios/data";

export const metadata: Metadata = { title: "Allocation" };

export default function AllocationPage({ params }: PageProps<"/p/[id]/allocation">) {
  return (
    <div className="mx-auto flex max-w-7xl flex-col gap-5">
      <Suspense fallback={<AllocationSkeleton />}>
        <Allocation params={params} />
      </Suspense>
    </div>
  );
}

async function Allocation({ params }: Pick<PageProps<"/p/[id]/allocation">, "params">) {
  const { id } = await params;
  const portfolio = await getPortfolio(id);
  const [summary, targets] = await Promise.all([getPortfolioSummary(portfolio.id), getTargets(portfolio.id)]);
  const targeted = hasTargets(targets.weights);

  const holdings: HoldingValue[] = summary.holdings.map((h) => ({
    assetId: h.assetId,
    displaySymbol: h.assetClass === "cash" ? `Cash ${h.currency}` : h.displaySymbol,
    name: h.name,
    assetClass: h.allocationClass,
    catalogClass: h.assetClass,
    isCash: h.assetClass === "cash",
    quantity: h.quantity,
    valueThb: h.valueThb,
  }));
  const drift = computeDrift(holdings, targets);
  const outOfBand = drift.filter((r) => r.outOfBand).length;

  return (
    <>
      <PageHeader
        crumbs={portfolioCrumbs(portfolio)}
        title="Allocation"
        description={
          targeted && (
            <p>
              Actual weights against your targets, rebalance band{" "}
              <span className="num font-medium text-foreground">±{formatPercent(targets.band)}</span>
              {summary.dataAsOf && (
                <>
                  , at the latest close on <span className="num">{formatDate(summary.dataAsOf)}</span>
                </>
              )}
            </p>
          )
        }
        actions={
          <TargetButton
            portfolioId={portfolio.id}
            targets={targets}
            label={targeted ? "Edit targets" : "Set targets"}
            variant={targeted ? "outline" : "default"}
          />
        }
      />

      {!targeted ? (
        <EmptyState
          icon={Target}
          title="No target allocation yet"
          description="Set the weight you want for each asset class, such as Thai stocks 30% and gold 15%. Crux then shows the drift from your actual weights and works out the amounts to rebalance."
          action={<TargetButton portfolioId={portfolio.id} targets={targets} label="Set targets" />}
        />
      ) : (
        <>
          <Card aria-labelledby="drift-title">
            <CardHeader
              titleId="drift-title"
              title="Actual vs. target"
              description="Bars are centred on the target: right is above, left is below. The grey area is the rebalance band."
              action={
                outOfBand > 0 ? (
                  <Badge variant="warning">
                    <span className="num">{outOfBand}</span> {outOfBand === 1 ? "class" : "classes"} outside the band
                  </Badge>
                ) : (
                  <Badge variant="secondary">All classes within the band</Badge>
                )
              }
            />
            <div className="pb-2">
              <DriftTable rows={drift} band={targets.band} />
            </div>
          </Card>

          <Card aria-labelledby="rebalance-title">
            <CardHeader
              titleId="rebalance-title"
              title="Rebalance calculator"
              description="The amounts that bring each class back to the targets you set, split across the assets in each class by the value held."
            />
            <div className="pb-2">
              <RebalanceCalculator holdings={holdings} targets={targets.weights} />
            </div>
          </Card>

          <p className="max-w-[80ch] type-caption text-muted-foreground">
            Based on the latest closes and exchange rate. Fees, taxes and minimum lot sizes are not included;
            units are estimated from the latest price.
            {summary.unpriced.length > 0 && (
              <> Assets without a price ({summary.unpriced.join(", ")}) are left out.</>
            )}
          </p>
        </>
      )}
    </>
  );
}

function AllocationSkeleton() {
  return (
    <div className="flex flex-col gap-4" aria-hidden>
      <Skeleton className="h-4 w-32" />
      <Skeleton className="h-8 w-56" />
      <Skeleton className="h-72 w-full rounded-xl" />
      <Skeleton className="h-96 w-full rounded-xl" />
    </div>
  );
}
