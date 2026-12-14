import { Menu } from "lucide-react";
import { Suspense, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { DemoBanner } from "@/components/onboarding/DemoBanner";
import { getCurrentUser } from "@/lib/auth";
import { listPortfolios } from "@/lib/portfolios/data";

import { PortfolioSwitcher } from "./PortfolioSwitcher";
import { SidebarNav, SidebarNavFallback } from "./SidebarNav";
import { UserMenu } from "./UserMenu";
import { Wordmark } from "./Wordmark";

async function activePortfolios() {
  const portfolios = await listPortfolios();
  return portfolios.filter((p) => !p.isArchived).map(({ id, name }) => ({ id, name }));
}

async function PortfolioSwitcherLoader() {
  return <PortfolioSwitcher portfolios={await activePortfolios()} />;
}

async function SidebarNavLoader() {
  return <SidebarNav portfolios={await activePortfolios()} />;
}

/** Wordmark, menu and the profile at the foot: the desktop sidebar and the mobile sheet. */
function SidebarContents() {
  return (
    <>
      <Wordmark />
      <div className="min-h-0 flex-1 overflow-y-auto">
        <Suspense fallback={<SidebarNavFallback />}>
          <SidebarNavLoader />
        </Suspense>
      </div>
      <SidebarAccount />
    </>
  );
}

/** Reads the session, so it streams in behind <Suspense>; the rest of the shell stays static. */
async function AccountMenu() {
  const user = await getCurrentUser();
  return <UserMenu email={user.email} displayName={user.displayName ?? (user.isAnonymous ? "Demo account" : null)} />;
}

/** Profile at the foot of the sidebar (desktop and the mobile sheet). */
function SidebarAccount() {
  return (
    <div className="border-t pt-2">
      <Suspense fallback={<Skeleton className="h-12 w-full rounded-lg" />}>
        <AccountMenu />
      </Suspense>
    </div>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-dvh bg-canvas">
      {/* First tab stop: jumps past the sidebar and topbar to the page content. */}
      <a
        href="#main"
        className="sr-only z-50 rounded-md bg-surface-raised text-sm font-medium shadow-overlay focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:px-3 focus:py-1.5"
      >
        Skip to content
      </a>
      {/* Desktop sidebar */}
      <aside className="sticky top-0 hidden h-dvh w-sidebar shrink-0 flex-col gap-6 border-r bg-sidebar px-3 pt-3 pb-3 lg:flex">
        <SidebarContents />
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-40 flex h-topbar items-center gap-2 border-b bg-surface-card/85 px-3 backdrop-blur-md lg:px-8">
          {/* Mobile sidebar */}
          <Sheet>
            <SheetTrigger asChild>
              <Button variant="ghost" size="icon" className="lg:hidden" aria-label="Open menu">
                <Menu aria-hidden />
              </Button>
            </SheetTrigger>
            <SheetContent side="left" className="w-sidebar gap-6 bg-sidebar px-3 pt-3 pb-3">
              <SheetTitle className="sr-only">Main menu</SheetTitle>
              <SidebarContents />
            </SheetContent>
          </Sheet>

          <Suspense fallback={<Skeleton className="h-control w-56" />}>
            <PortfolioSwitcherLoader />
          </Suspense>
        </header>

        <Suspense fallback={null}>
          <DemoBanner />
        </Suspense>

        <main id="main" tabIndex={-1} className="flex-1 px-4 pt-6 pb-10 outline-none lg:px-8">
          {children}
        </main>
      </div>
    </div>
  );
}
