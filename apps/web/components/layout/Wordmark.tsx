import Link from "next/link";

import { cn } from "@/lib/utils";

/** The wordmark: type only, no tile. Links home. */
export function Wordmark({ className }: { className?: string }) {
  return (
    <Link
      href="/dashboard"
      aria-label="Crux หน้าภาพรวม"
      className={cn(
        "inline-flex h-control items-center rounded-sm px-2.5 text-xl font-bold tracking-[-0.03em] text-foreground",
        className,
      )}
    >
      Crux
    </Link>
  );
}
