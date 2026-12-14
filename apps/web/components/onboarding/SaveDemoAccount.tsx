"use client";

import { MailCheck } from "lucide-react";
import { useActionState } from "react";
import { useFormStatus } from "react-dom";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { saveDemoAccount, type LoginState } from "@/lib/auth/actions";

function Submit() {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" disabled={pending}>
      {pending ? "Sending link…" : "Send confirmation link"}
    </Button>
  );
}

/** Turns a demo (anonymous) account into a normal one by confirming an email; data stays. */
export function SaveDemoAccount() {
  const [state, action] = useActionState<LoginState, FormData>(saveDemoAccount, { status: "idle" });
  if (state.status === "sent") {
    return (
      <div role="status" className="flex gap-2 rounded-md border border-success-border bg-success-subtle p-3 text-success">
        <MailCheck className="mt-0.5 size-4 shrink-0" aria-hidden />
        <p>
          Confirmation link sent to <span className="font-medium">{state.email}</span>. Open it to keep this account.
        </p>
      </div>
    );
  }
  return (
    <form action={action} className="flex max-w-md flex-col gap-3">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="save-email">Email</Label>
        <Input
          id="save-email"
          name="email"
          type="email"
          inputMode="email"
          autoComplete="email"
          placeholder="you@example.com"
          defaultValue={state.email}
          required
          aria-invalid={state.status === "error" || undefined}
        />
      </div>
      {state.status === "error" && (
        <p role="alert" className="type-caption text-danger">
          {state.message}
        </p>
      )}
      <div>
        <Submit />
      </div>
    </form>
  );
}
