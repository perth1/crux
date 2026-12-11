import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
  className,
}: {
  icon?: LucideIcon;
  title: string;
  description?: string;
  action?: ReactNode;
  className?: string;
}) {
  // Left-aligned on the page's own axis: no dashed box, no icon tile. The icon sits inline.
  return (
    <div className={cn("flex max-w-xl flex-col items-start gap-1.5 py-8", className)}>
      <h2 className="flex items-center gap-2 type-h3">
        {Icon && <Icon className="size-4 text-muted-foreground" aria-hidden />}
        {title}
      </h2>
      {description && <p className="text-muted-foreground">{description}</p>}
      {action && <div className="pt-3">{action}</div>}
    </div>
  );
}
