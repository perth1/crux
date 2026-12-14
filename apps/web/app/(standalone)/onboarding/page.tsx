import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";

import { DemoButton } from "@/components/onboarding/DemoButton";
import { Skeleton } from "@/components/ui/skeleton";
import { getCurrentUser } from "@/lib/auth";
import { listPortfolios } from "@/lib/portfolios/data";

import { OnboardingForm } from "./OnboardingForm";

export const metadata: Metadata = { title: "เริ่มต้นใช้งาน" };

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

  const greeting = user.displayName ? `ยินดีต้อนรับ ${user.displayName}` : "ยินดีต้อนรับสู่ Crux";
  return (
    <>
      <div className="flex flex-col gap-1">
        <h1 className="type-h1">{greeting}</h1>
        <p className="text-muted-foreground">
          เริ่มจากสร้างพอร์ตแรก แยกพอร์ตตามเป้าหมาย เช่น เกษียณ เทรด หรือเงินสำรอง ตั้งชื่อใหม่ได้ภายหลัง
        </p>
      </div>
      <OnboardingForm />
      <div className="flex items-center gap-3 type-caption text-muted-foreground">
        <span className="h-px flex-1 bg-border" />
        หรือ
        <span className="h-px flex-1 bg-border" />
      </div>
      <div className="flex flex-col gap-2">
        <p className="text-sm text-muted-foreground">
          อยากเห็นภาพก่อน? สร้างพอร์ตตัวอย่างที่ซื้อขายด้วยราคาจริงย้อนหลัง 3 ปี ลองทุกเครื่องมือแล้วลบทิ้งได้ทุกเมื่อ
          ส่วนประวัติจากที่อื่นนำเข้าด้วยไฟล์ CSV ได้หลังสร้างพอร์ต
        </p>
        <DemoButton variant="outline" size="lg">
          ใช้พอร์ตตัวอย่าง
        </DemoButton>
      </div>
    </>
  );
}
