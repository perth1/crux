import type { ComponentProps, ReactNode } from "react";

import { cn } from "@/lib/utils";

/** A panel on the app canvas: white (raised in dark mode), hairline edge, soft shadow. */
export function Card({ className, ...props }: ComponentProps<"section">) {
  return (
    <section
      data-slot="card"
      className={cn("flex min-w-0 flex-col rounded-xl border bg-surface-card shadow-card", className)}
      {...props}
    />
  );
}

/** Card title row: title and an optional description on the left, an action on the right. */
export function CardHeader({
  title,
  titleId,
  description,
  action,
  className,
}: {
  title: ReactNode;
  /** Pass when the card is a landmark: <Card aria-labelledby={titleId}>. */
  titleId?: string;
  description?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div data-slot="card-header" className={cn("flex items-start justify-between gap-3 px-5 pt-4 pb-3", className)}>
      <div className="flex min-w-0 flex-col gap-0.5">
        <h2 id={titleId} className="type-h3">
          {title}
        </h2>
        {description && <p className="type-caption text-muted-foreground">{description}</p>}
      </div>
      {action && <div className="flex shrink-0 items-center gap-2">{action}</div>}
    </div>
  );
}

export function CardBody({ className, ...props }: ComponentProps<"div">) {
  return <div data-slot="card-body" className={cn("px-5 pb-5", className)} {...props} />;
}
