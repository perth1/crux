import { ArrowRight, FileUp, Target, Wand2 } from "lucide-react";
import Link from "next/link";

import { AddTransactionButton } from "@/components/transactions/TransactionDialog";
import { Button } from "@/components/ui/button";

/** First steps for an empty portfolio, in the order the tools need them. */
export function GettingStarted({ portfolioId }: { portfolioId: string }) {
  const steps = [
    {
      icon: FileUp,
      title: "บันทึกเงินฝากและรายการซื้อ",
      body: "ทีละรายการ หรือนำเข้าประวัติทั้งหมดจากไฟล์ CSV ระบบคำนวณยอดถือ ต้นทุนเฉลี่ย และมูลค่าเป็นเงินบาทให้ เงินปันผลบันทึกอัตโนมัติ",
      actions: (
        <>
          <AddTransactionButton portfolioId={portfolioId} />
          <Button variant="outline" asChild>
            <Link href={`/p/${portfolioId}/transactions/import`}>
              <FileUp aria-hidden /> นำเข้า CSV
            </Link>
          </Button>
        </>
      ),
    },
    {
      icon: Target,
      title: "ตั้งสัดส่วนเป้าหมาย",
      body: "กำหนดสัดส่วนหุ้นไทย หุ้นสหรัฐ ทองคำ คริปโต และเงินสด แล้วดูว่าพอร์ตเบี่ยงไปเท่าไร พร้อมตัวคำนวณการปรับสัดส่วน",
      actions: (
        <Button variant="outline" asChild>
          <Link href={`/p/${portfolioId}/allocation`}>
            ไปที่สัดส่วนการลงทุน <ArrowRight aria-hidden />
          </Link>
        </Button>
      ),
    },
    {
      icon: Wand2,
      title: "วิเคราะห์ด้วยเครื่องมือ",
      body: "Optimizer หาสัดส่วนตามเป้าหมาย, ความเสี่ยงและ Monte Carlo, Backtest วิธีปรับสัดส่วน และผู้ช่วย AI ที่ตอบจากตัวเลขของพอร์ต",
      actions: (
        <Button variant="outline" asChild>
          <Link href={`/p/${portfolioId}/risk`}>
            ดูความเสี่ยงของพอร์ต <ArrowRight aria-hidden />
          </Link>
        </Button>
      ),
    },
  ];

  return (
    <section aria-labelledby="getting-started" className="flex max-w-3xl flex-col gap-4 py-4">
      <div className="flex flex-col gap-1">
        <h2 id="getting-started" className="type-h2">
          เริ่มต้นใช้งานพอร์ตนี้
        </h2>
        <p className="text-muted-foreground">ยังไม่มีรายการ ทำตามสามขั้นนี้ แล้วหน้านี้จะแสดงมูลค่า สัดส่วน และกราฟของพอร์ต</p>
      </div>
      <ol className="flex flex-col gap-3">
        {steps.map((s, i) => (
          <li key={s.title} className="flex gap-4 rounded-xl border bg-surface-card p-4 shadow-card">
            <span
              className="num flex size-7 shrink-0 items-center justify-center rounded-full bg-primary-subtle type-label text-primary-subtle-foreground"
              aria-hidden
            >
              {i + 1}
            </span>
            <div className="flex min-w-0 flex-col gap-2">
              <h3 className="flex items-center gap-2 type-h3">
                <s.icon className="size-4 text-muted-foreground" aria-hidden />
                {s.title}
              </h3>
              <p className="text-sm text-muted-foreground">{s.body}</p>
              <div className="flex flex-wrap gap-2 pt-1">{s.actions}</div>
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}
