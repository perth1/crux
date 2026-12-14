"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useSyncExternalStore } from "react";

import { cn } from "@/lib/utils";

import {
  CURRENT_PHASE,
  currentPortfolioId,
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
    // Inset focus ring: the nav scrolls (overflow-y-auto), which would clip an outset outline's sides.
    "focus-visible:-outline-offset-2",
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
        title={live ? disabledReason : "Coming soon"}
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

export interface SidebarPortfolio {
  id: string;
  name: string;
}

const LAST_PORTFOLIO_KEY = "crux:last-portfolio";

/** The portfolio last opened in this browser (localStorage), read without a hydration mismatch. */
function useLastPortfolioId(): string | null {
  return useSyncExternalStore(
    (onChange) => {
      window.addEventListener("storage", onChange);
      return () => window.removeEventListener("storage", onChange);
    },
    () => window.localStorage.getItem(LAST_PORTFOLIO_KEY),
    () => null,
  );
}

/**
 * Reads the URL, so it must render inside <Suspense> (see SidebarNavFallback). The portfolio
 * section never disappears: outside a portfolio (the all-portfolios view) it keeps pointing at the
 * portfolio last opened, so its links stay in the same place to go back to.
 */
export function SidebarNav({ portfolios }: { portfolios: SidebarPortfolio[] }) {
  const pathname = usePathname();
  const currentId = currentPortfolioId(pathname);
  const lastId = useLastPortfolioId();

  useEffect(() => {
    if (currentId) window.localStorage.setItem(LAST_PORTFOLIO_KEY, currentId);
  }, [currentId]);

  const selected =
    portfolios.find((p) => p.id === currentId) ??
    (currentId ? { id: currentId, name: "" } : null) ??
    portfolios.find((p) => p.id === lastId) ??
    portfolios[0] ??
    null;

  return <SidebarNavList pathname={pathname} selected={selected} />;
}

/** Static shell for prerendering: same menu and positions, nothing highlighted or linked yet. */
export function SidebarNavFallback() {
  return <SidebarNavList pathname="" selected={null} pending />;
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
      // Layout offsets, not viewport rects: the link is positioned (relative), so its offsetParent
      // is the nav, and scrolling or resizing the window cannot skew the measurement.
      pill.style.transform = `translate(${link.offsetLeft}px, ${link.offsetTop}px)`;
      pill.style.width = `${link.offsetWidth}px`;
      pill.style.height = `${link.offsetHeight}px`;
      pill.style.opacity = "1";
      nav.dataset.indicator = "ready";
    };
    place();
    // Slide only after the first placement, so the pill never flies in from the corner.
    const frame = requestAnimationFrame(() => {
      pill.dataset.animate = "true";
    });
    // Layout changes (window resize, the portfolio name streaming in) jump; only navigation slides.
    let resizeFrame = 0;
    const sizes = new WeakMap<Element, string>();
    const observer = new ResizeObserver((entries) => {
      // Observing reports every element once at the start; only real size changes count, so the
      // slide that navigation just started is not cut short.
      let changed = false;
      for (const e of entries) {
        const size = `${e.contentRect.width}x${e.contentRect.height}`;
        if (sizes.has(e.target) && sizes.get(e.target) !== size) changed = true;
        sizes.set(e.target, size);
      }
      if (!changed) return;
      delete pill.dataset.animate;
      place();
      cancelAnimationFrame(resizeFrame);
      resizeFrame = requestAnimationFrame(() => {
        pill.dataset.animate = "true";
      });
    });
    observer.observe(nav);
    // The portfolio name above the links streams in later and moves them down.
    for (const child of Array.from(nav.children)) observer.observe(child);
    return () => {
      cancelAnimationFrame(frame);
      cancelAnimationFrame(resizeFrame);
      observer.disconnect();
    };
  }, [pathname]);

  return (
    <div
      ref={ref}
      aria-hidden
      className={cn(
        "pointer-events-none absolute top-0 left-0 z-0 rounded-lg bg-surface-selected opacity-0",
        "data-[animate=true]:transition-[transform,opacity] data-[animate=true]:duration-[420ms] data-[animate=true]:ease-(--ease-standard)",
        "motion-reduce:transition-none",
      )}
    />
  );
}

function SidebarNavList({
  pathname,
  selected,
  pending = false,
}: {
  pathname: string;
  selected: SidebarPortfolio | null;
  pending?: boolean;
}) {
  return (
    <nav className="group/nav relative flex h-full flex-col gap-5" aria-label="Main menu">
      <ActiveIndicator pathname={pathname} />
      <div className="flex flex-col gap-0.5">
        {GLOBAL_NAV.map((item) => (
          <NavLink key={item.href} item={item} href={item.href} pathname={pathname} />
        ))}
      </div>

      <div className="flex flex-col gap-0.5">
        <div className="flex flex-col px-2.5 pb-1.5">
          <p className="type-label text-muted-foreground">Selected portfolio</p>
          {selected?.name ? (
            <p className="truncate text-sm font-medium text-foreground" title={selected.name}>
              {selected.name}
            </p>
          ) : (
            <span className="my-1 h-3.5 w-24 rounded-sm bg-surface-hover" aria-hidden />
          )}
        </div>
        {selected || pending ? (
          PORTFOLIO_NAV.map((item) => (
            <NavLink
              key={item.label}
              item={item}
              href={selected ? `/p/${selected.id}${item.href}` : null}
              pathname={pathname}
              disabledReason="Loading"
            />
          ))
        ) : (
          <p className="px-2.5 type-caption text-muted-foreground">Create a portfolio first to see holdings, transactions and analyses</p>
        )}
      </div>
    </nav>
  );
}
