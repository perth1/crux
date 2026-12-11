"use client";

import { useActionState } from "react";

import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { createPortfolio } from "@/lib/portfolios/actions";
import type { PortfolioFormState } from "@/lib/portfolios/schema";

import { FormSubmit, PortfolioFields } from "./PortfolioFields";

const IDLE: PortfolioFormState = { status: "idle" };

/** Controlled dialog — the caller owns `open` (switcher menu item, dashboard button). */
export function CreatePortfolioDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        {/* Remount the form on each open so old errors don't linger. */}
        {open && <CreateForm />}
      </DialogContent>
    </Dialog>
  );
}

function CreateForm() {
  // On success the action redirects to the new portfolio, which closes the dialog.
  const [state, action] = useActionState(createPortfolio, IDLE);
  return (
    <form action={action} className="flex flex-col gap-4">
      <DialogHeader>
        <DialogTitle>สร้างพอร์ตใหม่</DialogTitle>
        <DialogDescription>แยกพอร์ตตามเป้าหมาย เช่น เกษียณ เทรด หรือเงินสำรอง</DialogDescription>
      </DialogHeader>
      <PortfolioFields state={state} />
      <DialogFooter>
        <DialogClose asChild>
          <Button type="button" variant="outline">
            ยกเลิก
          </Button>
        </DialogClose>
        <FormSubmit pendingText="กำลังสร้าง…">สร้างพอร์ต</FormSubmit>
      </DialogFooter>
    </form>
  );
}
