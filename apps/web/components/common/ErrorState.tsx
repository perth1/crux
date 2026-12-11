import { TriangleAlert } from "lucide-react";
import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

export function ErrorState({
  title = "เกิดข้อผิดพลาด",
  description = "ไม่สามารถโหลดข้อมูลได้ กรุณาลองใหม่อีกครั้ง",
  action,
  className,
}: {
  title?: string;
  description?: string;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div role="alert" className={cn("flex max-w-xl flex-col items-start gap-1.5 py-8", className)}>
      <h2 className="flex items-center gap-2 type-h3">
        <TriangleAlert className="size-4 text-danger" aria-hidden />
        {title}
      </h2>
      <p className="text-muted-foreground">{description}</p>
      {action && <div className="pt-3">{action}</div>}
    </div>
  );
}
