"use client";

import { Check, ChevronsUpDown, LayoutGrid, Plus } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";

import { CreatePortfolioDialog } from "@/components/portfolio/CreatePortfolioDialog";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

import { currentPortfolioId } from "./nav";

export interface SwitcherPortfolio {
  id: string;
  name: string;
}

/** Topbar portfolio picker. Receives active portfolios from the server (AppShell). */
export function PortfolioSwitcher({ portfolios }: { portfolios: SwitcherPortfolio[] }) {
  const pathname = usePathname();
  const [creating, setCreating] = useState(false);
  const currentId = currentPortfolioId(pathname);
  const current = portfolios.find((p) => p.id === currentId);

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="outline" className="w-56 justify-between" aria-label="Choose portfolio">
            <span className={current ? "truncate" : "truncate text-muted-foreground"}>
              {current?.name ?? (portfolios.length ? "Choose portfolio" : "No portfolios yet")}
            </span>
            <ChevronsUpDown className="opacity-60" aria-hidden />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-64">
          <DropdownMenuLabel className="type-label text-muted-foreground">My portfolios</DropdownMenuLabel>
          {portfolios.map((p) => (
            <DropdownMenuItem key={p.id} asChild>
              <Link href={`/p/${p.id}`} aria-current={p.id === currentId ? "page" : undefined}>
                <span className="flex-1 truncate">{p.name}</span>
                {p.id === currentId && <Check className="text-brand!" aria-hidden />}
              </Link>
            </DropdownMenuItem>
          ))}
          <DropdownMenuSeparator />
          <DropdownMenuItem asChild>
            <Link href="/dashboard">
              <LayoutGrid aria-hidden /> All portfolios
            </Link>
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => setCreating(true)}>
            <Plus aria-hidden /> New portfolio
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <CreatePortfolioDialog open={creating} onOpenChange={setCreating} />
    </>
  );
}
