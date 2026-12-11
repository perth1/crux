import { ChevronDown } from "lucide-react";
import * as React from "react";
import { cn } from "cn";

/**
 * A real <select>, styled like Input: works with form actions and the platform picker on
 * phones, no portal or listbox re-implementation needed for short fixed lists.
 */
function NativeSelect({ className, children, ...props }: React.ComponentProps<"select">) {
  return (
    <div className={cn("relative", className)}>
      <select
        data-slot="native-select"
        className={cn(
          "h-control w-full appearance-none rounded-md border border-input bg-background py-1 pr-8 pl-2.5 text-md transition-colors duration-(--duration-fast) outline-none md:text-sm",
          "disabled:cursor-not-allowed disabled:opacity-50",
          "focus-visible:outline-2 focus-visible:-outline-offset-1 focus-visible:outline-solid focus-visible:outline-ring",
          "aria-invalid:border-danger aria-invalid:focus-visible:outline-danger",
        )}
        {...props}
      >
        {children}
      </select>
      <ChevronDown
        className="pointer-events-none absolute top-1/2 right-2.5 size-4 -translate-y-1/2 text-muted-foreground"
        aria-hidden
      />
    </div>
  );
}

export { NativeSelect };
