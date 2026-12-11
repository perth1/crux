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
    <Link href="/dashboard" className="flex items-center gap-2 px-3 text-base font-semibold">
      <span
        className="grid size-7 place-items-center rounded-sm bg-primary text-xs font-bold text-primary-foreground"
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
      <aside className="sticky top-0 hidden h-screen w-64 shrink-0 flex-col gap-6 border-r bg-sidebar px-3 py-4 lg:flex">
        <Brand />
        <SidebarNav />
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-40 flex h-14 items-center gap-3 border-b bg-background/95 px-4 backdrop-blur lg:px-6">
          {/* Mobile sidebar */}
          <Sheet>
            <SheetTrigger asChild>
              <Button variant="ghost" size="icon" className="lg:hidden" aria-label="เปิดเมนู">
                <Menu className="size-5" aria-hidden />
              </Button>
            </SheetTrigger>
            <SheetContent side="left" className="w-64 gap-6 bg-sidebar px-3 py-4">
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

        <main className="flex-1 px-4 py-6 lg:px-8">{children}</main>
      </div>
    </div>
  );
}
