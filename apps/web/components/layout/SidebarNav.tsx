"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { cn } from "@/lib/utils";

import { FOOTER_NAV, GLOBAL_NAV, PORTFOLIO_NAV, type NavItem } from "./nav";

/** Highest phase whose pages are live. Bump as each phase ships. */
const CURRENT_PHASE = 0;

function NavLink({ item, pathname }: { item: NavItem; pathname: string }) {
  const Icon = item.icon;
  const enabled = item.phase <= CURRENT_PHASE;
  const active = enabled && pathname === item.href;
  const classes = cn(
    "flex h-control items-center gap-2.5 rounded-md px-2.5 text-sm font-medium transition-colors duration-(--duration-fast)",
    active
      ? "bg-sidebar-accent text-sidebar-accent-foreground"
      : "text-muted-foreground hover:bg-surface-hover hover:text-foreground",
    !enabled && "pointer-events-none opacity-50",
  );

  if (!enabled) {
    return (
      <span className={classes} aria-disabled="true" title={`เปิดใช้งานใน Phase ${item.phase}`}>
        <Icon className="size-4" aria-hidden />
        {item.label}
      </span>
    );
  }

  return (
    <Link href={item.href} className={classes} aria-current={active ? "page" : undefined}>
      <Icon className="size-4" aria-hidden />
      {item.label}
    </Link>
  );
}

export function SidebarNav() {
  const pathname = usePathname();

  return (
    <nav className="flex h-full flex-col gap-4" aria-label="เมนูหลัก">
      <div className="flex flex-col gap-0.5">
        {GLOBAL_NAV.map((item) => (
          <NavLink key={item.href} item={item} pathname={pathname} />
        ))}
      </div>

      <div className="flex flex-col gap-0.5">
        <p className="px-2.5 pb-1 type-label text-muted-foreground">
          พอร์ตที่เลือก
        </p>
        {PORTFOLIO_NAV.map((item) => (
          <NavLink key={item.label} item={item} pathname={pathname} />
        ))}
      </div>

      <div className="mt-auto flex flex-col gap-0.5">
        {FOOTER_NAV.map((item) => (
          <NavLink key={item.href} item={item} pathname={pathname} />
        ))}
      </div>
    </nav>
  );
}
