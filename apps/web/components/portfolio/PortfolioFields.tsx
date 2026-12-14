"use client";

import { useFormStatus } from "react-dom";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  PORTFOLIO_DESCRIPTION_MAX,
  PORTFOLIO_NAME_MAX,
  type PortfolioFormState,
} from "@/lib/portfolios/schema";

/** Name + description inputs shared by the create, onboarding and edit forms. */
export function PortfolioFields({
  state,
  defaults,
}: {
  state: PortfolioFormState;
  defaults?: { name?: string; description?: string | null };
}) {
  const nameError = state.fieldErrors?.name;
  const values = state.values ?? defaults;
  const descriptionError = state.fieldErrors?.description;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="portfolio-name">Portfolio name</Label>
        <Input
          id="portfolio-name"
          name="name"
          required
          maxLength={PORTFOLIO_NAME_MAX}
          placeholder="e.g. Retirement"
          defaultValue={values?.name}
          aria-invalid={nameError ? true : undefined}
          aria-describedby={nameError ? "portfolio-name-error" : undefined}
          autoFocus
        />
        {nameError && (
          <p id="portfolio-name-error" className="type-caption text-danger">
            {nameError}
          </p>
        )}
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="portfolio-description">
          Description <span className="font-normal text-muted-foreground">(optional)</span>
        </Label>
        <Textarea
          id="portfolio-description"
          name="description"
          rows={2}
          maxLength={PORTFOLIO_DESCRIPTION_MAX}
          placeholder="This portfolio's goal or strategy"
          defaultValue={values?.description ?? undefined}
          aria-invalid={descriptionError ? true : undefined}
        />
        {descriptionError && <p className="type-caption text-danger">{descriptionError}</p>}
      </div>
      {state.status === "error" && state.message && (
        <p role="alert" className="type-caption text-danger">
          {state.message}
        </p>
      )}
    </div>
  );
}

export function FormSubmit({
  children,
  pendingText = "Saving…",
  ...props
}: React.ComponentProps<typeof Button> & { pendingText?: string }) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" {...props} disabled={pending || props.disabled}>
      {pending ? pendingText : children}
    </Button>
  );
}
