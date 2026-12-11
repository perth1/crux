import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";

import { Skeleton } from "@/components/ui/skeleton";
import { getCurrentUser } from "@/lib/auth";
import { listPortfolios } from "@/lib/portfolios/data";

import { OnboardingForm } from "./OnboardingForm";

export const metadata: Metadata = { title: "เริ่มต้นใช้งาน" };

export default function OnboardingPage() {
  return (
    <div className="flex w-full max-w-md flex-col gap-5 rounded-lg border bg-background p-6 shadow-raised">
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

  const greeting = user.displayName ? `ยินดีต้อนรับ ${user.displayName}` : "ยินดีต้อนรับสู่ Crux";
  return (
    <>
      <div className="flex flex-col gap-1">
        <p className="type-label text-brand">ขั้นตอนที่ 1 จาก 1</p>
        <h1 className="type-h1">{greeting}</h1>
        <p className="text-muted-foreground">
          เริ่มจากสร้างพอร์ตแรก แยกพอร์ตตามเป้าหมาย เช่น เกษียณ เทรด หรือเงินสำรอง — ตั้งชื่อใหม่ได้ภายหลัง
        </p>
      </div>
      <OnboardingForm />
    </>
  );
}
