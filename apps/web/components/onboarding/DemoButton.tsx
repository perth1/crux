"use client";

import { FlaskConical, OctagonAlert } from "lucide-react";
import { useActionState } from "react";
import { useFormStatus } from "react-dom";

import { Button } from "@/components/ui/button";
import { startDemo, type DemoState } from "@/lib/auth/actions";

function Submit({ children, ...props }: React.ComponentProps<typeof Button>) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" disabled={pending} {...props}>
      <FlaskConical aria-hidden />
      {pending ? "Building the sample portfolio…" : children}
    </Button>
  );
}

/**
 * Opens a sample portfolio built from real prices. Signed out: also starts a demo (anonymous)
 * account first. Signed in: adds the sample to the user's own portfolios.
 */
export function DemoButton({ children, ...props }: React.ComponentProps<typeof Button>) {
  const [state, action] = useActionState<DemoState, FormData>(startDemo, { status: "idle" });
  return (
    <form action={action} className="flex flex-col gap-2">
      <Submit {...props}>{children}</Submit>
      {state.status === "error" && (
        <p role="alert" className="flex gap-2 text-sm text-danger">
          <OctagonAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          {state.message}
        </p>
      )}
    </form>
  );
}
