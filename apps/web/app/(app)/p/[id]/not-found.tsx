import { SearchX } from "lucide-react";
import Link from "next/link";

import { EmptyState } from "@/components/common/EmptyState";
import { Button } from "@/components/ui/button";

export default function PortfolioNotFound() {
  return (
    <div className="mx-auto max-w-6xl">
      <EmptyState
        icon={SearchX}
        title="Portfolio not found"
        description="It may have been deleted, or you don't have access to it."
        action={
          <Button asChild variant="outline">
            <Link href="/dashboard">Back to overview</Link>
          </Button>
        }
      />
    </div>
  );
}
