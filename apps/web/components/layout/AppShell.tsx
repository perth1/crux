import { Menu } from "lucide-react";
import Link from "next/link";
import { Suspense, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { getCurrentUser } from "@/lib/auth";
import { listPortfolios } from "@/lib/portfolios/data";

import { PortfolioSwitcher } from "./PortfolioSwitcher";
import { SidebarNav, SidebarNavFallback } from "./SidebarNav";
import { ThemeToggle } from "./ThemeToggle";
import { UserMenu } from "./UserMenu";

function Brand() {
  return (
    <Link href="/dashboard" className="flex h-control items-center gap-2 px-2 type-h3">
      <span
        className="grid size-6 place-items-center rounded-sm bg-primary text-2xs font-bold text-primary-foreground"
        aria-hidden
      >
        Cx
      </span>
      Crux
    </Link>
  );
}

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

export function AppShell({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-screen">
      {/* Desktop sidebar */}
      <aside className="sticky top-0 hidden h-screen w-sidebar shrink-0 flex-col gap-4 border-r bg-sidebar px-2 py-2 lg:flex">
        <Brand />
        <Suspense fallback={<SidebarNavFallback />}>
          <SidebarNav />
        </Suspense>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-40 flex h-topbar items-center gap-2 border-b bg-background/95 px-3 backdrop-blur lg:px-4">
          {/* Mobile sidebar */}
          <Sheet>
            <SheetTrigger asChild>
              <Button variant="ghost" size="icon" className="lg:hidden" aria-label="เปิดเมนู">
                <Menu aria-hidden />
              </Button>
            </SheetTrigger>
            <SheetContent side="left" className="w-sidebar gap-4 bg-sidebar px-2 py-2">
              <SheetTitle className="sr-only">เมนูหลัก</SheetTitle>
              <Brand />
              <Suspense fallback={<SidebarNavFallback />}>
                <SidebarNav />
              </Suspense>
            </SheetContent>
          </Sheet>

          <Suspense fallback={<Skeleton className="h-control w-56" />}>
            <PortfolioSwitcherLoader />
          </Suspense>
          <div className="ml-auto flex items-center gap-1">
            <ThemeToggle />
            <Suspense fallback={<Skeleton className="size-control rounded-full" />}>
              <AccountMenu />
            </Suspense>
          </div>
        </header>

        <main className="flex-1 px-3 py-4 lg:px-4">{children}</main>
      </div>
    </div>
  );
}
