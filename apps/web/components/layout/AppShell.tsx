import { Menu } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";

import { PortfolioSwitcher } from "./PortfolioSwitcher";
import { SidebarNav } from "./SidebarNav";
import { ThemeToggle } from "./ThemeToggle";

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

export function AppShell({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-screen">
      {/* Desktop sidebar */}
      <aside className="sticky top-0 hidden h-screen w-sidebar shrink-0 flex-col gap-4 border-r bg-sidebar px-2 py-2 lg:flex">
        <Brand />
        <SidebarNav />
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
              <SidebarNav />
            </SheetContent>
          </Sheet>

          <PortfolioSwitcher />
          <div className="ml-auto flex items-center gap-1">
            <ThemeToggle />
          </div>
        </header>

        <main className="flex-1 px-3 py-4 lg:px-4">{children}</main>
      </div>
    </div>
  );
}
