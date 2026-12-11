"use client";

import { ErrorState } from "@/components/common/ErrorState";
import { Button } from "@/components/ui/button";

export default function HoldingsError({ retry }: { error: Error; retry: () => void }) {
  return (
    <div className="mx-auto max-w-6xl">
      <ErrorState
        description="โหลดข้อมูลสินทรัพย์ไม่สำเร็จ กรุณาลองใหม่อีกครั้ง"
        action={
          <Button variant="outline" onClick={retry}>
            ลองใหม่
          </Button>
        }
      />
    </div>
  );
}
