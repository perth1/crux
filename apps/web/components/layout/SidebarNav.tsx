"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useLayoutEffect, useRef } from "react";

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
    // z-10: above the sliding indicator, which paints the active item's background.
    "relative z-10 flex h-control items-center gap-2.5 rounded-lg px-2.5 text-sm transition-colors duration-(--duration-fast)",
    active
      ? // Until the indicator has measured itself (or with scripting off), the link fills itself.
        "bg-surface-selected font-medium text-primary-subtle-foreground group-data-[indicator=ready]/nav:bg-transparent"
      : "text-muted-foreground hover:bg-surface-hover hover:text-foreground",
  );

  if (!live || href === null) {
    // Not built yet: plain muted text, no hover, so it never reads as a broken link.
    return (
      <span
        className="flex h-control items-center gap-2.5 rounded-lg px-2.5 text-sm text-disabled"
        aria-disabled="true"
        title={live ? disabledReason : "เร็ว ๆ นี้"}
      >
        <Icon className="size-4" aria-hidden />
        {item.label}
      </span>
    );
  }

  return (
    <Link href={href} className={classes} aria-current={active ? "page" : undefined}>
      <Icon className={cn("size-4", active && "text-brand")} aria-hidden />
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

/**
 * One pill behind the active item that slides to the next one on navigation. Placed by measuring
 * the link with aria-current="page"; only `transform` animates (every item has the same size).
 */
function ActiveIndicator({ pathname }: { pathname: string }) {
  const ref = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    // The pill's own ref is attached before this effect runs; a ref on the parent <nav> is not yet
    // (React attaches a parent's refs after its children's layout effects), so walk up instead.
    const pill = ref.current;
    const nav = pill?.parentElement;
    if (!pill || !nav) return;
    const place = () => {
      const link = nav.querySelector<HTMLElement>('a[aria-current="page"]');
      if (!link) {
        pill.style.opacity = "0";
        delete nav.dataset.indicator;
        return;
      }
      const n = nav.getBoundingClientRect();
      const r = link.getBoundingClientRect();
      pill.style.transform = `translate(${r.left - n.left}px, ${r.top - n.top}px)`;
      pill.style.width = `${r.width}px`;
      pill.style.height = `${r.height}px`;
      pill.style.opacity = "1";
      nav.dataset.indicator = "ready";
    };
    place();
    // Slide only after the first placement, so the pill never flies in from the corner.
    const frame = requestAnimationFrame(() => {
      pill.dataset.animate = "true";
    });
    const observer = new ResizeObserver(place);
    observer.observe(nav);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [pathname]);

  return (
    <div
      ref={ref}
      aria-hidden
      className={cn(
        "pointer-events-none absolute top-0 left-0 z-0 rounded-lg border border-transparent opacity-0 shadow-raised",
        "bg-origin-border [background-clip:padding-box,border-box]",
        "data-[animate=true]:transition-[transform,opacity] data-[animate=true]:duration-[420ms] data-[animate=true]:ease-(--ease-standard)",
        "motion-reduce:transition-none",
      )}
      style={{
        // Fill = page canvas; border = a brand-scale gradient (tokens, so dark mode follows).
        backgroundImage:
          "linear-gradient(var(--bg), var(--bg)), linear-gradient(to right, var(--primary-200), var(--primary-400), var(--primary-200), var(--primary-400))",
      }}
    />
  );
}

function SidebarNavList({ pathname }: { pathname: string }) {
  const portfolioId = currentPortfolioId(pathname);

  return (
    <nav className="group/nav relative flex h-full flex-col gap-4" aria-label="เมนูหลัก">
      <ActiveIndicator pathname={pathname} />
      <div className="flex flex-col gap-0.5">
        {GLOBAL_NAV.map((item) => (
          <NavLink key={item.href} item={item} href={item.href} pathname={pathname} />
        ))}
      </div>

      <div className="flex flex-col gap-0.5">
        <p className="px-2.5 pb-1 type-label text-muted-foreground">พอร์ตที่เลือก</p>
        {portfolioId ? (
          PORTFOLIO_NAV.map((item) => (
            <NavLink
              key={item.label}
              item={item}
              href={portfolioId ? `/p/${portfolioId}${item.href}` : null}
              pathname={pathname}
            />
          ))
        ) : (
          <p className="px-2.5 type-caption text-muted-foreground">
            เลือกพอร์ตจากเมนูด้านบน เพื่อดูสินทรัพย์ รายการ และผลวิเคราะห์ของพอร์ตนั้น
          </p>
        )}
      </div>

      <div className="mt-auto flex flex-col gap-0.5">
        {FOOTER_NAV.map((item) => (
          <NavLink key={item.href} item={item} href={item.href} pathname={pathname} />
        ))}
      </div>
    </nav>
  );
}
