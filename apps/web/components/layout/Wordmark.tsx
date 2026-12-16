import Link from "next/link";

import { CruxMark } from "@/components/brand/CruxMark";
import { cn } from "@/lib/utils";

/** The wordmark: the C mark standing in for the first letter, then "rux". Links home. */
export function Wordmark({ className }: { className?: string }) {
  return (
    <Link
      href="/dashboard"
      aria-label="Crux home"
      className={cn(
        "inline-flex h-control items-center rounded-sm px-2 text-2xl leading-none font-bold tracking-[-0.03em] text-foreground",
        className,
      )}
    >
      <CruxMark className="mr-[0.04em] h-[0.92em] w-auto translate-y-[0.02em]" />
      <span aria-hidden>rux</span>
    </Link>
  );
}
