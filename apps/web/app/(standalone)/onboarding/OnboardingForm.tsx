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
      <PortfolioFields state={state} defaults={{ name: "พอร์ตหลัก" }} />
      <FormSubmit size="lg" pendingText="กำลังสร้าง…">
        สร้างพอร์ตและเริ่มใช้งาน
      </FormSubmit>
    </form>
  );
}
