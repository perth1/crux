"use client";

import { ChevronDown } from "lucide-react";
import { useTransition } from "react";
import { toast } from "sonner";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ASSET_CLASS_BG, ASSET_CLASS_LABEL, GROUPABLE_CLASSES, type AssetClass } from "@/lib/assets/meta";
import { setAllocationClass } from "@/lib/assets/override-actions";
import { cn } from "@/lib/utils";

/**
 * Which class a holding counts toward in allocation (e.g. a gold ETF as gold, a bond ETF as bonds).
 * Applies to every portfolio of the user; prices, units and currency never change.
 */
export function ClassMenu({
  assetId,
  symbol,
  catalogClass,
  allocationClass,
}: {
  assetId: string;
  symbol: string;
  catalogClass: AssetClass;
  allocationClass: AssetClass;
}) {
  const [pending, start] = useTransition();
  const regrouped = allocationClass !== catalogClass;

  const choose = (value: string) => {
    if (value === allocationClass) return;
    start(async () => {
      const result = await setAllocationClass(assetId, value);
      if (result.status === "success") toast.success(result.message);
      else toast.error(result.message);
    });
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        disabled={pending}
        aria-label={`กลุ่มที่ ${symbol} นับเป็น: ${ASSET_CLASS_LABEL[allocationClass]} เปลี่ยนกลุ่ม`}
        className={cn(
          "inline-flex h-control-sm items-center gap-1.5 rounded-sm border px-2 type-caption transition-colors duration-(--duration-fast)",
          "focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring disabled:opacity-60",
          regrouped
            ? "border-transparent bg-surface-selected font-medium text-foreground"
            : "text-muted-foreground hover:bg-surface-hover hover:text-foreground",
        )}
      >
        <span className={cn("size-2 shrink-0 rounded-[2px]", ASSET_CLASS_BG[allocationClass])} aria-hidden />
        {ASSET_CLASS_LABEL[allocationClass]}
        <ChevronDown className="size-3" aria-hidden />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-56">
        <DropdownMenuLabel className="font-normal text-muted-foreground">
          นับ {symbol} ในสัดส่วนการลงทุนเป็น
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuRadioGroup value={allocationClass} onValueChange={choose}>
          {GROUPABLE_CLASSES.map((c) => (
            <DropdownMenuRadioItem key={c} value={c}>
              <span className={cn("size-2 shrink-0 rounded-[2px]", ASSET_CLASS_BG[c])} aria-hidden />
              {ASSET_CLASS_LABEL[c]}
              {c === catalogClass && <span className="ml-auto text-muted-foreground">ตามตลาด</span>}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
