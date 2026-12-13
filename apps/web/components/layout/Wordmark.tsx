import Link from "next/link";

import { cn } from "@/lib/utils";

/** The wordmark: a letter tile and the name. Links home. */
export function Wordmark({ className }: { className?: string }) {
  return (
    <Link
      href="/dashboard"
      aria-label="Crux หน้าภาพรวม"
      className={cn(
        "inline-flex h-control items-center gap-2.5 rounded-sm px-2 text-xl font-bold tracking-[-0.03em] text-foreground",
        className,
      )}
    >
      <span
        className="grid size-7 place-items-center rounded-lg bg-foreground text-sm font-extrabold tracking-normal text-background"
        aria-hidden
      >
        C
      </span>
      Crux
    </Link>
  );
}
