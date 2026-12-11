"use client";

import { ErrorState } from "@/components/common/ErrorState";
import { Button } from "@/components/ui/button";

export default function TransactionsError({ retry }: { error: Error; retry: () => void }) {
  return (
    <div className="mx-auto max-w-6xl">
      <ErrorState
        description="โหลดรายการซื้อขายไม่สำเร็จ กรุณาลองใหม่อีกครั้ง"
        action={
          <Button variant="outline" onClick={retry}>
            ลองใหม่
          </Button>
        }
      />
    </div>
  );
}
