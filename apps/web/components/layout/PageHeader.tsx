import { ChevronRight } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

export interface Crumb {
  label: string;
  href: string;
}

/**
 * Page title block shared by the dashboard and every portfolio page. The breadcrumb always starts
 * at "ภาพรวมทุกพอร์ต", so moving between the all-portfolios view and one portfolio has one fixed
 * way back, in the same place on every page.
 */
export function PageHeader({
  crumbs = [],
  title,
  badge,
  description,
  actions,
  className,
}: {
  crumbs?: Crumb[];
  title: ReactNode;
  badge?: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  className?: string;
}) {
  return (
    <header className={cn("flex flex-wrap items-end justify-between gap-x-6 gap-y-3", className)}>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        {crumbs.length > 0 && (
          <nav aria-label="ตำแหน่งของหน้า">
            <ol className="flex min-w-0 items-center gap-1 type-caption text-muted-foreground">
              {crumbs.map((c) => (
                <li key={c.href} className="flex min-w-0 items-center gap-1">
                  <Link
                    href={c.href}
                    className="truncate rounded-sm transition-colors duration-(--duration-fast) hover:text-foreground"
                  >
                    {c.label}
                  </Link>
                  <ChevronRight className="size-3.5 shrink-0 text-disabled" aria-hidden />
                </li>
              ))}
            </ol>
          </nav>
        )}
        <div className="flex min-w-0 items-center gap-2">
          <h1 className="truncate type-h1">{title}</h1>
          {badge}
        </div>
        {description && <div className="type-caption text-muted-foreground">{description}</div>}
      </div>
      {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
    </header>
  );
}

export const ALL_PORTFOLIOS_CRUMB: Crumb = { label: "ภาพรวมทุกพอร์ต", href: "/dashboard" };
export const portfolioCrumbs = (p: { id: string; name: string }): Crumb[] => [
  ALL_PORTFOLIOS_CRUMB,
  { label: p.name, href: `/p/${p.id}` },
];
