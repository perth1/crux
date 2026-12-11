"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { cn } from "@/lib/utils";

import {
  CURRENT_PHASE,
  currentPortfolioId,
  FOOTER_NAV,
  GLOBAL_NAV,
  PORTFOLIO_NAV,
  type NavItem,
} from "./nav";

function NavLink({
  item,
  href,
  pathname,
  disabledReason,
}: {
  item: NavItem;
  /** Resolved href, or null when the item has no target yet (e.g. no portfolio selected). */
  href: string | null;
  pathname: string;
  disabledReason?: string;
}) {
  const Icon = item.icon;
  const live = item.phase <= CURRENT_PHASE;
  const active = live && href !== null && pathname === href;
  const classes = cn(
    "flex h-control items-center gap-2.5 rounded-md px-2.5 text-sm font-medium transition-colors duration-(--duration-fast)",
    active
      ? "bg-sidebar-accent text-sidebar-accent-foreground"
      : "text-muted-foreground hover:bg-surface-hover hover:text-foreground",
    (!live || href === null) && "pointer-events-none opacity-50",
  );

  if (!live || href === null) {
    return (
      <span className={classes} aria-disabled="true" title={live ? disabledReason : "เร็ว ๆ นี้"}>
        <Icon className="size-4" aria-hidden />
        {item.label}
      </span>
    );
  }

  return (
    <Link href={href} className={classes} aria-current={active ? "page" : undefined}>
      <Icon className="size-4" aria-hidden />
      {item.label}
    </Link>
  );
}

/** Reads the URL, so it must render inside <Suspense> (see SidebarNavFallback). */
export function SidebarNav() {
  return <SidebarNavList pathname={usePathname()} />;
}

/** Static shell for prerendering: same menu, nothing highlighted, portfolio items disabled. */
export function SidebarNavFallback() {
  return <SidebarNavList pathname="" />;
}

function SidebarNavList({ pathname }: { pathname: string }) {
  const portfolioId = currentPortfolioId(pathname);

  return (
    <nav className="flex h-full flex-col gap-4" aria-label="เมนูหลัก">
      <div className="flex flex-col gap-0.5">
        {GLOBAL_NAV.map((item) => (
          <NavLink key={item.href} item={item} href={item.href} pathname={pathname} />
        ))}
      </div>

      <div className="flex flex-col gap-0.5">
        <p className="px-2.5 pb-1 type-label text-muted-foreground">พอร์ตที่เลือก</p>
        {PORTFOLIO_NAV.map((item) => (
          <NavLink
            key={item.label}
            item={item}
            href={portfolioId ? `/p/${portfolioId}${item.href}` : null}
            pathname={pathname}
            disabledReason="เลือกพอร์ตก่อน"
          />
        ))}
      </div>

      <div className="mt-auto flex flex-col gap-0.5">
        {FOOTER_NAV.map((item) => (
          <NavLink key={item.href} item={item} href={item.href} pathname={pathname} />
        ))}
      </div>
    </nav>
  );
}
