"use client";

import { ChevronsUpDown, LogOut, Monitor, Moon, Settings, Sun, SunMoon } from "lucide-react";
import Link from "next/link";
import { useTheme } from "next-themes";

import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { signOut } from "@/lib/auth/actions";

const THEME_LABEL: Record<string, string> = { light: "สว่าง", dark: "มืด", system: "ตามระบบ" };

/** Profile button at the foot of the sidebar: display mode, settings and sign-out live behind it. */
export function UserMenu({ email, displayName }: { email: string | null; displayName: string | null }) {
  const { theme, setTheme } = useTheme();
  const label = displayName ?? email ?? "บัญชีของฉัน";
  const initial = label.trim().charAt(0).toUpperCase() || "?";

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={`เมนูบัญชี ${label}`}
        className="flex h-12 w-full min-w-0 items-center gap-2.5 rounded-lg px-2 text-left transition-colors duration-(--duration-fast) outline-none hover:bg-surface-hover focus-visible:ring-2 focus-visible:ring-ring data-[state=open]:bg-surface-selected"
      >
        <Avatar size="sm">
          <AvatarFallback className="bg-primary-subtle type-label text-primary-subtle-foreground">{initial}</AvatarFallback>
        </Avatar>
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-sm font-medium">{label}</span>
          {displayName && email && <span className="truncate type-caption text-muted-foreground">{email}</span>}
        </span>
        <ChevronsUpDown className="size-4 shrink-0 text-muted-foreground" aria-hidden />
      </DropdownMenuTrigger>
      <DropdownMenuContent side="top" align="start" className="max-w-80 min-w-(--radix-dropdown-menu-trigger-width)">
        <DropdownMenuLabel className="flex flex-col">
          <span className="truncate">{label}</span>
          {displayName && email && (
            <span className="truncate type-caption font-normal text-muted-foreground">{email}</span>
          )}
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuSub>
          {/* nowrap: Thai has no spaces to break on, so a narrow menu split words mid-syllable. */}
          <DropdownMenuSubTrigger className="whitespace-nowrap">
            <SunMoon aria-hidden /> โหมดการแสดงผล
            <span className="ml-auto pl-3 type-caption text-muted-foreground">{THEME_LABEL[theme ?? ""] ?? ""}</span>
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent>
            <DropdownMenuRadioGroup value={theme} onValueChange={setTheme}>
              <DropdownMenuRadioItem value="light">
                <Sun aria-hidden /> สว่าง
              </DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="dark">
                <Moon aria-hidden /> มืด
              </DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="system">
                <Monitor aria-hidden /> ตามระบบ
              </DropdownMenuRadioItem>
            </DropdownMenuRadioGroup>
          </DropdownMenuSubContent>
        </DropdownMenuSub>
        <DropdownMenuItem asChild>
          <Link href="/settings">
            <Settings aria-hidden /> ตั้งค่า
          </Link>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <form action={signOut}>
          <DropdownMenuItem asChild>
            <button type="submit" className="w-full">
              <LogOut aria-hidden /> ออกจากระบบ
            </button>
          </DropdownMenuItem>
        </form>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
