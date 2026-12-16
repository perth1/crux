import { cn } from "@/lib/utils";

/**
 * The Crux mark: a geometric C with a sharp inward focal cut. Drawn in currentColor so it follows
 * the text colour in both themes. The viewBox is cropped to the glyph so it sits like a letter.
 * Source: crux-logo-draft-01.svg (256 × 256); the same paths are in app/icon.svg.
 */
export function CruxMark({ className, title }: { className?: string; title?: string }) {
  return (
    <svg
      viewBox="35 20 186 190"
      className={cn("shrink-0", className)}
      fill="currentColor"
      role={title ? "img" : undefined}
      aria-hidden={title ? undefined : true}
      aria-label={title}
    >
      <path
        fillRule="evenodd"
        d="M130 20C77.5 20 35 62.5 35 115s42.5 95 95 95c34 0 63-17.5 80-45l-33-20c-11 18-27 29-47 29-32.5 0-59-26.5-59-59s26.5-59 59-59c20 0 36 11 47 29l33-20C193 37.5 164 20 130 20Z"
      />
      <path d="M156 97l65 18-65 18 14-18Z" />
    </svg>
  );
}
