import { Briefcase } from "lucide-react";
import type { Metadata } from "next";

import { EmptyState } from "@/components/common/EmptyState";

export const metadata: Metadata = { title: "ภาพรวมทุกพอร์ต" };

export default function DashboardPage() {
  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold">ภาพรวมทุกพอร์ต</h1>
        <p className="text-sm text-muted-foreground">มูลค่ารวมและสัดส่วนสินทรัพย์ของทุกพอร์ต (หน่วย: บาท)</p>
      </div>
      <EmptyState
        icon={Briefcase}
        title="ยังไม่มีพอร์ต"
        description="สร้างพอร์ตแรกและตั้งเป้าหมายสัดส่วนการลงทุน (Target Allocation) เพื่อเริ่มติดตามมูลค่าพอร์ต — เปิดใช้งานใน Phase 1"
      />
    </div>
  );
}
