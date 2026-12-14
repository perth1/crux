"use client";

import { Plus } from "lucide-react";
import { useCallback, useState } from "react";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";

import { TransactionForm, type EditableTransaction } from "./TransactionForm";

/** Controlled modal: the caller owns `open`. The form remounts on each open, so old errors clear. */
export function TransactionDialog({
  portfolioId,
  transaction,
  open,
  onOpenChange,
}: {
  portfolioId: string;
  transaction?: EditableTransaction;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const close = useCallback(() => onOpenChange(false), [onOpenChange]);
  /** While a save runs, Escape, outside clicks and the close button do nothing. */
  const [busy, setBusy] = useState(false);
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next && busy) return;
        onOpenChange(next);
      }}
    >
      {/* Header and footer stay put; only the form body scrolls on short screens. */}
      <DialogContent className="flex max-h-[min(90dvh,760px)] flex-col gap-0 overflow-hidden p-0 sm:max-w-lg [&>[data-slot=dialog-close]]:top-3">
        {open && (
          <TransactionForm
            portfolioId={portfolioId}
            transaction={transaction}
            onDone={() => {
              setBusy(false);
              close();
            }}
            onPendingChange={setBusy}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

export function AddTransactionButton({
  portfolioId,
  ...props
}: { portfolioId: string } & React.ComponentProps<typeof Button>) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button onClick={() => setOpen(true)} {...props}>
        <Plus aria-hidden /> Add transaction
      </Button>
      <TransactionDialog portfolioId={portfolioId} open={open} onOpenChange={setOpen} />
    </>
  );
}
