import { ArrowRight, FileUp, Target, Wand2 } from "lucide-react";
import Link from "next/link";

import { AddTransactionButton } from "@/components/transactions/TransactionDialog";
import { Button } from "@/components/ui/button";

/** First steps for an empty portfolio, in the order the tools need them. */
export function GettingStarted({ portfolioId }: { portfolioId: string }) {
  const steps = [
    {
      icon: FileUp,
      title: "Record deposits and purchases",
      body: "One at a time, or import your whole history from a CSV file. Crux works out holdings, average cost and value in THB, and books dividends automatically.",
      actions: (
        <>
          <AddTransactionButton portfolioId={portfolioId} />
          <Button variant="outline" asChild>
            <Link href={`/p/${portfolioId}/transactions/import`}>
              <FileUp aria-hidden /> Import CSV
            </Link>
          </Button>
        </>
      ),
    },
    {
      icon: Target,
      title: "Set a target allocation",
      body: "Choose weights for Thai stocks, US stocks, gold, crypto and cash, see how far the portfolio has drifted, and size a rebalance.",
      actions: (
        <Button variant="outline" asChild>
          <Link href={`/p/${portfolioId}/allocation`}>
            Go to allocation <ArrowRight aria-hidden />
          </Link>
        </Button>
      ),
    },
    {
      icon: Wand2,
      title: "Analyse with the tools",
      body: "The optimizer for weights by objective, risk and Monte Carlo, backtests of rebalancing rules, and an AI assistant that answers from your portfolio's figures.",
      actions: (
        <Button variant="outline" asChild>
          <Link href={`/p/${portfolioId}/risk`}>
            View portfolio risk <ArrowRight aria-hidden />
          </Link>
        </Button>
      ),
    },
  ];

  return (
    <section aria-labelledby="getting-started" className="flex max-w-3xl flex-col gap-4 py-4">
      <div className="flex flex-col gap-1">
        <h2 id="getting-started" className="type-h2">
          Get started with this portfolio
        </h2>
        <p className="text-muted-foreground">No transactions yet. Follow these three steps and this page will show the portfolio&apos;s value, allocation and chart.</p>
      </div>
      <ol className="flex flex-col gap-3">
        {steps.map((s, i) => (
          <li key={s.title} className="flex gap-4 rounded-xl border bg-surface-card p-4 shadow-card">
            <span
              className="num flex size-7 shrink-0 items-center justify-center rounded-full bg-primary-subtle type-label text-primary-subtle-foreground"
              aria-hidden
            >
              {i + 1}
            </span>
            <div className="flex min-w-0 flex-col gap-2">
              <h3 className="flex items-center gap-2 type-h3">
                <s.icon className="size-4 text-muted-foreground" aria-hidden />
                {s.title}
              </h3>
              <p className="text-sm text-muted-foreground">{s.body}</p>
              <div className="flex flex-wrap gap-2 pt-1">{s.actions}</div>
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}
