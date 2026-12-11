import type { Metadata } from "next";
import { Suspense } from "react";

import { Skeleton } from "@/components/ui/skeleton";
import { getProfile } from "@/lib/profile/data";
import { ratioToPercent } from "@/lib/profile/schema";

import { DeleteAccountSection, ProfileForm, ThemeSetting } from "./SettingsForms";

export const metadata: Metadata = { title: "ตั้งค่า" };

function Section({
  title,
  description,
  children,
  tone = "default",
}: {
  title: string;
  description?: string;
  children: React.ReactNode;
  tone?: "default" | "danger";
}) {
  return (
    <section
      className={
        tone === "danger"
          ? "grid gap-4 rounded-lg border border-danger-border p-4 md:grid-cols-[14rem_1fr]"
          : "grid gap-4 rounded-lg border p-4 md:grid-cols-[14rem_1fr]"
      }
    >
      <div>
        <h2 className={tone === "danger" ? "type-h3 text-danger" : "type-h3"}>{title}</h2>
        {description && <p className="type-caption text-muted-foreground">{description}</p>}
      </div>
      <div className="min-w-0">{children}</div>
    </section>
  );
}

export default function SettingsPage() {
  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-4">
      <h1 className="type-h1">ตั้งค่า</h1>
      <Suspense fallback={<Skeleton className="h-64 w-full rounded-lg" />}>
        <SettingsContent />
      </Suspense>
      <Section title="การแสดงผล" description="ธีมสีของหน้าจอ บันทึกในเบราว์เซอร์นี้">
        <ThemeSetting />
      </Section>
    </div>
  );
}

async function SettingsContent() {
  const profile = await getProfile();
  return (
    <>
      <Section
        title="โปรไฟล์"
        description="อัตราผลตอบแทนไร้ความเสี่ยงใช้คำนวณ Sharpe Ratio และ Optimizer"
      >
        <ProfileForm
          email={profile.email}
          displayName={profile.displayName}
          riskFreePercent={ratioToPercent(profile.riskFreeRate)}
        />
      </Section>
      <Section
        title="ลบบัญชี"
        description="ลบบัญชีและข้อมูลทั้งหมด (พอร์ต รายการ ผลวิเคราะห์) อย่างถาวรตาม PDPA"
        tone="danger"
      >
        <DeleteAccountSection email={profile.email} />
      </Section>
    </>
  );
}
