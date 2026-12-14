import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";

import { DemoButton } from "@/components/onboarding/DemoButton";
import { Skeleton } from "@/components/ui/skeleton";
import { getCurrentUser } from "@/lib/auth";
import { listPortfolios } from "@/lib/portfolios/data";

import { OnboardingForm } from "./OnboardingForm";

export const metadata: Metadata = { title: "Get started" };

export default function OnboardingPage() {
  return (
    <div className="flex flex-col gap-6">
      <Suspense fallback={<Skeleton className="h-72 w-full" />}>
        <Onboarding />
      </Suspense>
    </div>
  );
}

async function Onboarding() {
  const [user, portfolios] = await Promise.all([getCurrentUser(), listPortfolios()]);
  // Onboarding is only for the very first portfolio.
  if (portfolios.length > 0) redirect("/dashboard");

  const greeting = user.displayName ? `Welcome, ${user.displayName}` : "Welcome to Crux";
  return (
    <>
      <div className="flex flex-col gap-1">
        <h1 className="type-h1">{greeting}</h1>
        <p className="text-muted-foreground">
          Start by creating your first portfolio. Keep one per goal, such as retirement, trading or an emergency fund; you can rename it later.
        </p>
      </div>
      <OnboardingForm />
      <div className="flex items-center gap-3 type-caption text-muted-foreground">
        <span className="h-px flex-1 bg-border" />
        or
        <span className="h-px flex-1 bg-border" />
      </div>
      <div className="flex flex-col gap-2">
        <p className="text-sm text-muted-foreground">
          Want to look around first? Create a sample portfolio traded at three years of real prices, try every tool and
          delete it whenever you like. History from elsewhere can be imported from a CSV file once a portfolio exists.
        </p>
        <DemoButton variant="outline" size="lg">
          Use the sample portfolio
        </DemoButton>
      </div>
    </>
  );
}
