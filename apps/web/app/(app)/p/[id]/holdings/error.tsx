"use client";

import { ErrorState } from "@/components/common/ErrorState";
import { Button } from "@/components/ui/button";

export default function HoldingsError({ retry }: { error: Error; retry: () => void }) {
  return (
    <div className="mx-auto max-w-6xl">
      <ErrorState
        description="Couldn't load holdings. Please try again."
        action={
          <Button variant="outline" onClick={retry}>
            Try again
          </Button>
        }
      />
    </div>
  );
}
