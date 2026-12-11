import { Info } from "lucide-react";

import { cn } from "@/lib/utils";

/** Mandatory on every page that shows analysis (PLAN.md §1, CLAUDE.md). Do not edit the wording. */
export const DISCLAIMER_TEXT =
  "การวิเคราะห์นี้เป็นเพียงการรวบรวมข้อมูลเพื่อการศึกษาเท่านั้น ไม่ใช่คำชี้ชวนในการลงทุน ผู้ลงทุนควรศึกษาข้อมูลเพิ่มเติมก่อนตัดสินใจ";

export function Disclaimer({
  variant = "footer",
  className,
}: {
  variant?: "banner" | "footer";
  className?: string;
}) {
  if (variant === "banner") {
    return (
      <div
        role="note"
        className={cn(
          "flex items-start gap-2 rounded-md border bg-surface px-3 py-2 type-caption text-muted-foreground",
          className,
        )}
      >
        <Info className="mt-0.5 size-4 shrink-0 text-info" aria-hidden />
        <p>{DISCLAIMER_TEXT}</p>
      </div>
    );
  }

  return (
    <p role="note" className={cn("border-t pt-3 type-caption text-muted-foreground", className)}>
      {DISCLAIMER_TEXT}
    </p>
  );
}
