import { cn } from "@/lib/utils";

/**
 * The assistant's mark: a glass sphere with a slowly swirling brand-coloured core. `active` speeds
 * the swirl up and makes it breathe while an answer is on its way. Decorative only (aria-hidden);
 * the status text next to it carries the meaning. Motion stops under prefers-reduced-motion.
 */
export function AiOrb({ size = 40, active = false, className }: { size?: number; active?: boolean; className?: string }) {
  return (
    <span
      aria-hidden
      data-active={active || undefined}
      className={cn("ai-orb shrink-0", className)}
      style={{ width: size, height: size, ["--orb-size" as string]: `${size}px` }}
    />
  );
}
