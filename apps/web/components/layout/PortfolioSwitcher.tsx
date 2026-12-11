"use client";

import { ChevronsUpDown, Plus } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

/**
 * Placeholder until Phase 1 (portfolios CRUD). Will receive the user's portfolios as props
 * and navigate to `/p/[id]` on select.
 */
export function PortfolioSwitcher() {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" className="w-56 justify-between" aria-label="เลือกพอร์ต">
          <span className="truncate text-muted-foreground">ยังไม่มีพอร์ต</span>
          <ChevronsUpDown className="size-4 opacity-60" aria-hidden />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-56">
        <DropdownMenuLabel>พอร์ตของฉัน</DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem disabled>
          <Plus className="size-4" aria-hidden /> สร้างพอร์ตใหม่
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
