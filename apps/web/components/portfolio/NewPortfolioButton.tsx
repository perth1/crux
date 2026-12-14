"use client";

import { Plus } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";

import { CreatePortfolioDialog } from "./CreatePortfolioDialog";

export function NewPortfolioButton(props: React.ComponentProps<typeof Button>) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button onClick={() => setOpen(true)} {...props}>
        <Plus aria-hidden /> New portfolio
      </Button>
      <CreatePortfolioDialog open={open} onOpenChange={setOpen} />
    </>
  );
}
