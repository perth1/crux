"use client";

import { Archive, ArchiveRestore, Ellipsis, Pencil, Trash2 } from "lucide-react";
import { useActionState, useEffect, useState, useTransition } from "react";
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
  Dialog,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { deletePortfolio, setPortfolioArchived, updatePortfolio } from "@/lib/portfolios/actions";
import type { PortfolioSummary } from "@/lib/portfolios/data";
import type { PortfolioFormState } from "@/lib/portfolios/schema";

import { FormSubmit, PortfolioFields } from "./PortfolioFields";

const IDLE: PortfolioFormState = { status: "idle" };

/** "⋯" menu on the portfolio page: edit, archive/restore, delete. */
export function PortfolioActions({ portfolio }: { portfolio: PortfolioSummary }) {
  const [dialog, setDialog] = useState<"edit" | "delete" | null>(null);
  const [archiving, startArchive] = useTransition();

  const toggleArchive = () =>
    startArchive(async () => {
      const result = await setPortfolioArchived(portfolio.id, !portfolio.isArchived);
      if (result.status === "success") toast.success(result.message);
      else toast.error(result.message ?? "Couldn't save");
    });

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="outline" size="icon" aria-label="Portfolio actions" disabled={archiving}>
            <Ellipsis aria-hidden />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-48">
          <DropdownMenuItem onSelect={() => setDialog("edit")}>
            <Pencil aria-hidden /> Edit name and description
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={toggleArchive}>
            {portfolio.isArchived ? (
              <>
                <ArchiveRestore aria-hidden /> Restore
              </>
            ) : (
              <>
                <Archive aria-hidden /> Archive
              </>
            )}
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" onSelect={() => setDialog("delete")}>
            <Trash2 aria-hidden /> Delete portfolio
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <Dialog open={dialog === "edit"} onOpenChange={(o) => setDialog(o ? "edit" : null)}>
        <DialogContent>
          {dialog === "edit" && <EditForm portfolio={portfolio} onDone={() => setDialog(null)} />}
        </DialogContent>
      </Dialog>

      <AlertDialog open={dialog === "delete"} onOpenChange={(o) => setDialog(o ? "delete" : null)}>
        <AlertDialogContent>
          {dialog === "delete" && <DeleteForm portfolio={portfolio} />}
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

function EditForm({ portfolio, onDone }: { portfolio: PortfolioSummary; onDone: () => void }) {
  const [state, action] = useActionState(updatePortfolio, IDLE);

  useEffect(() => {
    if (state.status === "success") {
      toast.success(state.message);
      onDone();
    }
  }, [state, onDone]);

  return (
    <form action={action} className="flex flex-col gap-4">
      <DialogHeader>
        <DialogTitle>Edit portfolio</DialogTitle>
      </DialogHeader>
      <input type="hidden" name="id" value={portfolio.id} />
      <PortfolioFields state={state} defaults={portfolio} />
      <DialogFooter>
        <DialogClose asChild>
          <Button type="button" variant="outline">
            Cancel
          </Button>
        </DialogClose>
        <FormSubmit>Save</FormSubmit>
      </DialogFooter>
    </form>
  );
}

function DeleteForm({ portfolio }: { portfolio: PortfolioSummary }) {
  const [state, action] = useActionState(deletePortfolio, IDLE);
  const [confirm, setConfirm] = useState("");
  const matches = confirm.trim() === portfolio.name;

  return (
    <form action={action} className="flex flex-col gap-4">
      <AlertDialogHeader>
        <AlertDialogTitle>Delete “{portfolio.name}”?</AlertDialogTitle>
        <AlertDialogDescription>
          Everything in this portfolio will be deleted permanently and cannot be recovered. To keep it for later, use “Archive” instead.
        </AlertDialogDescription>
      </AlertDialogHeader>
      <input type="hidden" name="id" value={portfolio.id} />
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="confirm-delete">
          Type <span className="font-semibold">{portfolio.name}</span> to confirm
        </Label>
        <Input
          id="confirm-delete"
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
  );
}
