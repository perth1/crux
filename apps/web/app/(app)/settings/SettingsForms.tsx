"use client";

import { Monitor, Moon, Sun } from "lucide-react";
import { useTheme } from "next-themes";
import { useActionState, useEffect, useState, useSyncExternalStore } from "react";
import { toast } from "sonner";

import { FormSubmit } from "@/components/portfolio/PortfolioFields";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import { deleteAccount, updateProfile, type DeleteAccountState } from "@/lib/profile/actions";
import { RISK_FREE_MAX_PERCENT, type ProfileFormState } from "@/lib/profile/schema";

export function ProfileForm({
  email,
  displayName,
  riskFreePercent,
}: {
  email: string | null;
  displayName: string | null;
  riskFreePercent: string;
}) {
  const [state, action] = useActionState<ProfileFormState, FormData>(updateProfile, { status: "idle" });

  useEffect(() => {
    if (state.status === "success") toast.success(state.message);
    if (state.status === "error" && state.message) toast.error(state.message);
  }, [state]);

  const nameError = state.fieldErrors?.displayName;
  const rateError = state.fieldErrors?.riskFreeRate;

  return (
    <form action={action} className="flex max-w-md flex-col gap-3">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="email">Email</Label>
        <Input id="email" value={email ?? "No email"} readOnly disabled />
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="displayName">Display name</Label>
        <Input
          id="displayName"
          name="displayName"
          maxLength={60}
          defaultValue={state.values?.displayName ?? displayName ?? ""}
          aria-invalid={nameError ? true : undefined}
        />
        {nameError && <p className="type-caption text-danger">{nameError}</p>}
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="riskFreeRate">Risk-free rate</Label>
        <div className="relative w-40">
          <Input
            id="riskFreeRate"
            name="riskFreeRate"
            inputMode="decimal"
            className="num pr-8 text-right"
            defaultValue={state.values?.riskFreeRate ?? riskFreePercent}
            aria-invalid={rateError ? true : undefined}
            aria-describedby="riskFreeRate-hint"
          />
          <span className="pointer-events-none absolute inset-y-0 right-2.5 grid place-items-center text-muted-foreground">
            %
          </span>
        </div>
        <p id="riskFreeRate-hint" className="type-caption text-muted-foreground">
          a year, from 0.00% to {RISK_FREE_MAX_PERCENT}.00%, e.g. the yield on short-term government bonds
        </p>
        {rateError && <p className="type-caption text-danger">{rateError}</p>}
      </div>
      <FormSubmit className="self-start">Save</FormSubmit>
    </form>
  );
}

const THEMES = [
  { value: "light", label: "Light", icon: Sun },
  { value: "dark", label: "Dark", icon: Moon },
  { value: "system", label: "System", icon: Monitor },
] as const;

const subscribeNoop = () => () => {};

export function ThemeSetting() {
  const { theme, setTheme } = useTheme();
  // Theme is only known on the client; avoid a hydration mismatch on the selected state.
  const mounted = useSyncExternalStore(subscribeNoop, () => true, () => false);

  return (
    <div role="radiogroup" aria-label="Theme" className="inline-flex rounded-md border p-0.5">
      {THEMES.map(({ value, label, icon: Icon }) => {
        const selected = mounted && theme === value;
        return (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={selected}
            onClick={() => setTheme(value)}
            className={cn(
              "inline-flex h-control-sm items-center gap-1.5 rounded-sm px-3 text-sm font-medium transition-colors duration-(--duration-fast) focus-visible:ring-2 focus-visible:ring-ring",
              selected
                ? "bg-surface-selected text-primary-subtle-foreground"
                : "text-muted-foreground hover:bg-surface-hover hover:text-foreground",
            )}
          >
            <Icon className="size-3.5" aria-hidden />
            {label}
          </button>
        );
      })}
    </div>
  );
}

export function DeleteAccountSection({ email }: { email: string | null }) {
  const [open, setOpen] = useState(false);
  const [state, action] = useActionState<DeleteAccountState, FormData>(deleteAccount, { status: "idle" });
  const [confirm, setConfirm] = useState("");
  const phrase = email ?? "delete account";
  const matches = confirm.trim().toLowerCase() === phrase.toLowerCase();

  return (
    <AlertDialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (!o) setConfirm("");
      }}
    >
      <AlertDialogTrigger asChild>
        <Button
          variant="outline"
          className="border-danger-border text-danger hover:border-danger hover:bg-danger-subtle"
        >
          Delete account and all data
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <form action={action} className="flex flex-col gap-4">
          <AlertDialogHeader>
            <AlertDialogTitle>Delete your account permanently?</AlertDialogTitle>
            <AlertDialogDescription>
              Your account, portfolios, transactions and analyses are deleted immediately and cannot be recovered.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="confirm-account">
              Type <span className="font-semibold">{phrase}</span> to confirm
            </Label>
            <Input
              id="confirm-account"
              name="confirm"
              autoComplete="off"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
            />
          </div>
          {state.status === "error" && state.message && (
            <p role="alert" className="type-caption text-danger">
              {state.message}
            </p>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel type="button">Cancel</AlertDialogCancel>
            <FormSubmit variant="destructive" disabled={!matches} pendingText="Deleting…">
              Delete permanently
            </FormSubmit>
          </AlertDialogFooter>
        </form>
      </AlertDialogContent>
    </AlertDialog>
  );
}
