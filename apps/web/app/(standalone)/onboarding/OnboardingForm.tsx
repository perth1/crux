"use client";

import { useActionState } from "react";

import { FormSubmit, PortfolioFields } from "@/components/portfolio/PortfolioFields";
import { createPortfolio } from "@/lib/portfolios/actions";
import type { PortfolioFormState } from "@/lib/portfolios/schema";

const IDLE: PortfolioFormState = { status: "idle" };

export function OnboardingForm() {
  const [state, action] = useActionState(createPortfolio, IDLE);
  return (
    <form action={action} className="flex flex-col gap-4">
      <PortfolioFields state={state} defaults={{ name: "Main portfolio" }} />
      <FormSubmit size="lg" pendingText="Creating…">
        Create portfolio and get started
      </FormSubmit>
    </form>
  );
}
