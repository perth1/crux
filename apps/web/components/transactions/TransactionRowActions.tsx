"use client";

import { Ellipsis, Pencil, Trash2 } from "lucide-react";
import { useState, useTransition } from "react";
import { toast } from "sonner";

import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { deleteTransaction } from "@/lib/transactions/actions";

import type { EditableTransaction } from "./TransactionForm";
import { TransactionDialog } from "./TransactionDialog";

export function TransactionRowActions({
  portfolioId,
  transaction,
  summary,
  canEdit = true,
}: {
  portfolioId: string;
  transaction: EditableTransaction;
  /** False for entry types that can no longer be recorded (old hand-entered dividends and fees). */
  canEdit?: boolean;
  /** e.g. "Buy PTT 12 Dec 2026", used in labels and the delete prompt. */
  summary: string;
}) {
  const [dialog, setDialog] = useState<"edit" | "delete" | null>(null);
  const [deleting, startDelete] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const confirmDelete = () =>
    startDelete(async () => {
      const result = await deleteTransaction(portfolioId, transaction.id);
      if (result.status === "success") {
        toast.success(result.message);
        if (result.warning) toast.warning(result.warning, { duration: 10_000 });
        setDialog(null);
      } else {
        setError(result.message ?? "Couldn't delete");
      }
    });

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${summary}`}>
            <Ellipsis aria-hidden />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-40">
          {canEdit && (
            <DropdownMenuItem onSelect={() => setDialog("edit")}>
              <Pencil aria-hidden /> Edit
            </DropdownMenuItem>
          )}
          <DropdownMenuItem
            variant="destructive"
            onSelect={() => {
              setError(null);
              setDialog("delete");
            }}
          >
            <Trash2 aria-hidden /> Delete
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <TransactionDialog
        portfolioId={portfolioId}
        transaction={transaction}
        open={dialog === "edit"}
        onOpenChange={(o) => setDialog(o ? "edit" : null)}
      />

      <AlertDialog open={dialog === "delete"} onOpenChange={(o) => setDialog(o ? "delete" : null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {summary}?</AlertDialogTitle>
            <AlertDialogDescription>
              Holdings, cash and the value chart will be recalculated from the remaining transactions.
            </AlertDialogDescription>
          </AlertDialogHeader>
          {error && (
            <p role="alert" className="type-caption text-danger">
              {error}
            </p>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel type="button">Cancel</AlertDialogCancel>
            <Button variant="destructive" onClick={confirmDelete} disabled={deleting}>
              {deleting ? "Deleting…" : "Delete transaction"}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
