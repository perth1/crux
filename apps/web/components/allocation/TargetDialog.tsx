"use client";

import { Target } from "lucide-react";
import { useActionState, useCallback, useEffect, useState } from "react";
import { toast } from "sonner";

import { FormSubmit } from "@/components/portfolio/PortfolioFields";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { saveTargets } from "@/lib/allocation/actions";
import type { Targets } from "@/lib/allocation/rebalance";
import { percentTotal, toPercentInput, type TargetFormState, type TargetFormValues } from "@/lib/allocation/schema";
import { ASSET_CLASS_BG, ASSET_CLASS_LABEL, ASSET_CLASS_ORDER } from "@/lib/assets/meta";
import { formatNumber } from "@/lib/format";
import { enterToNextField } from "@/lib/forms/enter-to-next";
import { cn } from "@/lib/utils";

const IDLE: TargetFormState = { status: "idle" };

export function TargetButton({
  portfolioId,
  targets,
  label,
  ...props
}: { portfolioId: string; targets: Targets; label: string } & React.ComponentProps<typeof Button>) {
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  return (
    <>
      <Button onClick={() => setOpen(true)} {...props}>
        <Target aria-hidden /> {label}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-md">
          {open && <TargetForm portfolioId={portfolioId} targets={targets} onDone={close} />}
        </DialogContent>
      </Dialog>
    </>
  );
}

function initialValues(targets: Targets): TargetFormValues {
  return {
    ...(Object.fromEntries(ASSET_CLASS_ORDER.map((c) => [c, toPercentInput(targets.weights[c])])) as Omit<
      TargetFormValues,
      "band"
    >),
    band: toPercentInput(targets.band),
  };
}

function TargetForm({ portfolioId, targets, onDone }: { portfolioId: string; targets: Targets; onDone: () => void }) {
  const [state, action] = useActionState(saveTargets.bind(null, portfolioId), IDLE);
  const [values, setValues] = useState<TargetFormValues>(() =>
    state.status === "error" && state.values ? state.values : initialValues(targets),
  );

  useEffect(() => {
    if (state.status === "success") {
      toast.success("Targets saved");
      onDone();
    }
  }, [state, onDone]);

  const errors = state.status === "error" ? state.fieldErrors : undefined;
  const total = percentTotal(values);
  const balanced = total.eq(100);
  const set = (field: keyof TargetFormValues) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setValues((v) => ({ ...v, [field]: e.target.value }));

  return (
    <form action={action} onKeyDown={enterToNextField} className="flex flex-col gap-4">
      <DialogHeader>
        <DialogTitle>Target allocation</DialogTitle>
        <DialogDescription>Set a weight for each asset class. They must add up to 100%; a blank class counts as 0%.</DialogDescription>
      </DialogHeader>

      <fieldset className="flex flex-col gap-2">
        <legend className="sr-only">Target weight per asset class</legend>
        {ASSET_CLASS_ORDER.map((c, i) => (
          <div key={c} className="grid grid-cols-[minmax(0,1fr)_8rem] items-center gap-3">
            <Label htmlFor={`target-${c}`} className="flex items-center gap-2 font-normal">
              <span className={cn("size-2.5 shrink-0 rounded-[3px]", ASSET_CLASS_BG[c])} aria-hidden />
              {ASSET_CLASS_LABEL[c]}
            </Label>
            <div className="flex flex-col gap-1">
              <PercentInput
                id={`target-${c}`}
                name={c}
                value={values[c]}
                onChange={set(c)}
                invalid={Boolean(errors?.[c])}
                autoFocus={i === 0}
              />
              {errors?.[c] && <p className="type-caption text-danger">{errors[c]}</p>}
            </div>
          </div>
        ))}
        <div className="grid grid-cols-[minmax(0,1fr)_8rem] items-center gap-3 border-t pt-2">
          <span className="font-medium">Total</span>
          <span
            className={cn("num pr-8 text-right font-medium", balanced ? "text-foreground" : "text-warning")}
            aria-live="polite"
          >
            {formatNumber(total.toString())}%
          </span>
        </div>
        {errors?.total && !balanced && (
          <p role="alert" className="type-caption text-danger">
            {errors.total}
          </p>
        )}
      </fieldset>

      <div className="grid grid-cols-[minmax(0,1fr)_8rem] items-start gap-3">
        <div className="flex flex-col gap-0.5">
          <Label htmlFor="target-band">Rebalance band</Label>
          <p className="type-caption text-muted-foreground">A class further than this from its target is flagged.</p>
        </div>
        <div className="flex flex-col gap-1">
          <PercentInput
            id="target-band"
            name="band"
            value={values.band}
            onChange={set("band")}
            invalid={Boolean(errors?.band)}
            prefix="±"
          />
          {errors?.band && <p className="type-caption text-danger">{errors.band}</p>}
        </div>
      </div>

      {state.status === "error" && state.message && (
        <p role="alert" className="type-caption text-danger">
          {state.message}
        </p>
      )}

      <DialogFooter>
        <DialogClose asChild>
          <Button type="button" variant="outline">
            Cancel
          </Button>
        </DialogClose>
        <FormSubmit>Save targets</FormSubmit>
      </DialogFooter>
    </form>
  );
}

function PercentInput({
  invalid,
  prefix,
  ...props
}: { invalid: boolean; prefix?: string } & React.ComponentProps<typeof Input>) {
  return (
    <div className="relative">
      {prefix && (
        <span className="pointer-events-none absolute inset-y-0 left-2.5 flex items-center text-muted-foreground" aria-hidden>
          {prefix}
        </span>
      )}
      <Input
        inputMode="decimal"
        autoComplete="off"
        placeholder="0"
        className={cn("num pr-8 text-right", prefix && "pl-6")}
        aria-invalid={invalid || undefined}
        {...props}
      />
      <span className="pointer-events-none absolute inset-y-0 right-2.5 flex items-center text-muted-foreground" aria-hidden>
        %
      </span>
    </div>
  );
}
