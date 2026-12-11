import { SearchX } from "lucide-react";
import Link from "next/link";

import { EmptyState } from "@/components/common/EmptyState";
import { Button } from "@/components/ui/button";

export default function PortfolioNotFound() {
  return (
    <div className="mx-auto max-w-6xl">
      <EmptyState
        icon={SearchX}
        title="ไม่พบพอร์ตนี้"
        description="พอร์ตอาจถูกลบไปแล้ว หรือคุณไม่มีสิทธิ์เข้าถึง"
        action={
          <Button asChild variant="outline">
            <Link href="/dashboard">กลับไปหน้าภาพรวม</Link>
          </Button>
        }
      />
    </div>
  );
}
