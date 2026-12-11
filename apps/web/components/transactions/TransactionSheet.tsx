"use client";

import { Plus } from "lucide-react";
import { useCallback, useState } from "react";

import { Button } from "@/components/ui/button";
import { Sheet, SheetContent } from "@/components/ui/sheet";

import { TransactionForm, type EditableTransaction } from "./TransactionForm";

/** Controlled sheet: the caller owns `open`. The form remounts on each open, so old errors clear. */
export function TransactionSheet({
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
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="w-full gap-0 sm:max-w-md">
        {open && <TransactionForm portfolioId={portfolioId} transaction={transaction} onDone={close} />}
      </SheetContent>
    </Sheet>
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
        <Plus aria-hidden /> เพิ่มรายการ
      </Button>
      <TransactionSheet portfolioId={portfolioId} open={open} onOpenChange={setOpen} />
    </>
  );
}
