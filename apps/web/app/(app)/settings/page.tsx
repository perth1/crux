import type { Metadata } from "next";
import { Suspense } from "react";

import { SaveDemoAccount } from "@/components/onboarding/SaveDemoAccount";
import { Skeleton } from "@/components/ui/skeleton";
import { getCurrentUser } from "@/lib/auth";
import { getProfile } from "@/lib/profile/data";
import { ratioToPercent } from "@/lib/profile/schema";

import { DeleteAccountSection, ProfileForm, ThemeSetting } from "./SettingsForms";

export const metadata: Metadata = { title: "Settings" };

function Section({
  id,
  title,
  description,
  children,
  tone = "default",
}: {
  id?: string;
  title: string;
  description?: string;
  children: React.ReactNode;
  tone?: "default" | "danger";
}) {
  // Sections part with a hairline, never a box; the danger section is marked by its heading.
  return (
    <section id={id} className="scroll-mt-20 grid gap-x-10 gap-y-4 border-t py-6 md:grid-cols-[15rem_minmax(0,1fr)]">
      <div className="flex flex-col gap-1">
        <h2 className={tone === "danger" ? "type-h3 text-danger" : "type-h3"}>{title}</h2>
        {description && <p className="type-caption text-muted-foreground">{description}</p>}
      </div>
      <div className="min-w-0">{children}</div>
    </section>
  );
}

export default function SettingsPage() {
  return (
    <div className="mx-auto flex max-w-4xl flex-col">
      <h1 className="pb-6 type-h1">Settings</h1>
      <Suspense fallback={null}>
        <SaveAccountSection />
      </Suspense>
      <Suspense fallback={<Skeleton className="h-64 w-full rounded-lg" />}>
        <ProfileSection />
      </Suspense>
      <Section title="Appearance" description="Colour theme, saved in this browser">
        <ThemeSetting />
      </Section>
      <Suspense fallback={<Skeleton className="h-24 w-full rounded-lg" />}>
        <DangerSection />
      </Suspense>
    </div>
  );
}

async function SaveAccountSection() {
  const user = await getCurrentUser();
  if (!user.isAnonymous) return null;
  return (
    <Section
      id="save-account"
      title="Keep this demo account"
      description="Demo accounts are deleted automatically after 7 days. Confirm an email to keep your portfolios and transactions."
    >
      <SaveDemoAccount />
    </Section>
  );
}

async function ProfileSection() {
  const profile = await getProfile();
  return (
    <Section
      title="Profile"
      description="The risk-free rate is used for the Sharpe ratio and the optimizer"
    >
      <ProfileForm
        email={profile.email}
        displayName={profile.displayName}
        riskFreePercent={ratioToPercent(profile.riskFreeRate)}
      />
    </Section>
  );
}

async function DangerSection() {
  const profile = await getProfile();
  return (
    <Section
      title="Delete account"
      description="Permanently delete your account and all data (portfolios, transactions, analyses), as provided for by the PDPA"
      tone="danger"
    >
      <DeleteAccountSection email={profile.email} />
    </Section>
  );
}
