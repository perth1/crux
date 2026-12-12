import { Menu } from "lucide-react";
import { Suspense, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { getCurrentUser } from "@/lib/auth";
import { listPortfolios } from "@/lib/portfolios/data";

import { PortfolioSwitcher } from "./PortfolioSwitcher";
import { SidebarNav, SidebarNavFallback } from "./SidebarNav";
import { UserMenu } from "./UserMenu";
import { Wordmark } from "./Wordmark";

async function PortfolioSwitcherLoader() {
  const portfolios = await listPortfolios();
  const active = portfolios.filter((p) => !p.isArchived).map(({ id, name }) => ({ id, name }));
  return <PortfolioSwitcher portfolios={active} />;
}

/** Reads the session, so it streams in behind <Suspense>; the rest of the shell stays static. */
async function AccountMenu() {
  const user = await getCurrentUser();
  return <UserMenu email={user.email} displayName={user.displayName} />;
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
    <div className="flex min-h-dvh">
      {/* Desktop sidebar */}
      <aside className="sticky top-0 hidden h-dvh w-sidebar shrink-0 flex-col gap-5 border-r bg-sidebar px-2 pt-2 pb-3 lg:flex">
        <Wordmark />
        <div className="min-h-0 flex-1 overflow-y-auto">
          <Suspense fallback={<SidebarNavFallback />}>
            <SidebarNav />
          </Suspense>
        </div>
        <SidebarAccount />
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-40 flex h-topbar items-center gap-2 border-b bg-background px-3 lg:px-6">
          {/* Mobile sidebar */}
          <Sheet>
            <SheetTrigger asChild>
              <Button variant="ghost" size="icon" className="lg:hidden" aria-label="เปิดเมนู">
                <Menu aria-hidden />
              </Button>
            </SheetTrigger>
            <SheetContent side="left" className="w-sidebar gap-5 bg-sidebar px-2 pt-2 pb-3">
              <SheetTitle className="sr-only">เมนูหลัก</SheetTitle>
              <Wordmark />
              <div className="min-h-0 flex-1 overflow-y-auto">
                <Suspense fallback={<SidebarNavFallback />}>
                  <SidebarNav />
                </Suspense>
              </div>
              <SidebarAccount />
            </SheetContent>
          </Sheet>

          <Suspense fallback={<Skeleton className="h-control w-56" />}>
            <PortfolioSwitcherLoader />
          </Suspense>
        </header>

        <main className="flex-1 px-4 pt-6 pb-10 lg:px-8">{children}</main>
      </div>
    </div>
  );
}
