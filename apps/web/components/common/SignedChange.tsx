import { formatSignedChange, type Numeric } from "@/lib/format";
import { cn } from "@/lib/utils";

/** A gain or loss: colour always paired with ▲▼ and a sign (PLAN.md §8.1). */
export function SignedChange({
  value,
  kind = "thb",
  className,
}: {
  value: Numeric | null | undefined;
  kind?: "thb" | "percent" | "number";
  className?: string;
}) {
  const c = formatSignedChange(value, kind);
  return (
    <span
      className={cn(
        "num whitespace-nowrap",
        c.direction === "up" && "text-gain",
        c.direction === "down" && "text-loss",
        className,
      )}
    >
      {c.arrow && (
        <span aria-hidden className="mr-0.5 text-[0.8em]">
          {c.arrow}
        </span>
      )}
      {c.text}
    </span>
  );
}
