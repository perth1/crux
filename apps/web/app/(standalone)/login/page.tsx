import type { Metadata } from "next";
import { Suspense } from "react";

import { DemoButton } from "@/components/onboarding/DemoButton";
import { Skeleton } from "@/components/ui/skeleton";

import { LoginForm } from "./LoginForm";

export const metadata: Metadata = { title: "Sign in" };

const ERRORS: Record<string, string> = {
  callback:
    "This link has expired or was already used. If you opened it in another browser or device, request a new link from this browser.",
  oauth: "Signing in with Google failed. Please try again.",
};

const NOTICES: Record<string, string> = {
  deleted: "Your account and all its data have been deleted.",
};

export default function LoginPage({ searchParams }: PageProps<"/login">) {
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="type-h1">Sign in to Crux</h1>
        {/* On wide screens this line is the layout's right column. */}
        <p className="text-muted-foreground lg:hidden">Every asset and your target allocation, in one place</p>
      </div>

      {/* searchParams are request data — stream them in behind a boundary (cacheComponents). */}
      <Suspense fallback={<Skeleton className="h-44 w-full" />}>
        <LoginFormWithParams searchParams={searchParams} />
      </Suspense>

      <section aria-labelledby="demo" className="flex flex-col gap-2 rounded-lg border bg-surface p-4">
        <h2 id="demo" className="type-h3">
          Not ready to sign up?
        </h2>
        <p className="text-sm text-muted-foreground">
          Explore a sample portfolio traded at three years of real prices, with every tool. It is yours alone and is
          deleted after 7 days (you can keep it later by adding an email).
        </p>
        <DemoButton variant="secondary" size="lg" className="w-full">
          Try it now — no sign-up
        </DemoButton>
      </section>

      <p className="border-t pt-4 type-caption text-muted-foreground">
        By signing in you agree that your email is stored for sign-in only. You can delete your account and all its data at any time in Settings.
      </p>
    </div>
  );
}

async function LoginFormWithParams({ searchParams }: Pick<PageProps<"/login">, "searchParams">) {
  const params = await searchParams;
  const next = typeof params.next === "string" ? params.next : undefined;
  const error = typeof params.error === "string" ? ERRORS[params.error] : undefined;
  const notice = typeof params.notice === "string" ? NOTICES[params.notice] : undefined;
  return <LoginForm next={next} initialError={error} initialNotice={notice} />;
}
