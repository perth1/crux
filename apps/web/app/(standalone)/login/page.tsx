import type { Metadata } from "next";
import { Suspense } from "react";

import { DemoButton } from "@/components/onboarding/DemoButton";
import { Skeleton } from "@/components/ui/skeleton";

import { LoginForm } from "./LoginForm";

export const metadata: Metadata = { title: "เข้าสู่ระบบ" };

const ERRORS: Record<string, string> = {
  callback:
    "ลิงก์หมดอายุหรือถูกใช้ไปแล้ว หากเปิดลิงก์จากเบราว์เซอร์หรืออุปกรณ์อื่น กรุณาขอลิงก์ใหม่จากเบราว์เซอร์นี้",
  oauth: "เข้าสู่ระบบด้วย Google ไม่สำเร็จ กรุณาลองใหม่อีกครั้ง",
};

const NOTICES: Record<string, string> = {
  deleted: "ลบบัญชีและข้อมูลทั้งหมดเรียบร้อยแล้ว",
};

export default function LoginPage({ searchParams }: PageProps<"/login">) {
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="type-h1">เข้าสู่ระบบ Crux</h1>
        {/* On wide screens this line is the layout's right column. */}
        <p className="text-muted-foreground lg:hidden">จัดการพอร์ตหลายสินทรัพย์และสัดส่วนการลงทุนในที่เดียว</p>
      </div>

      {/* searchParams are request data — stream them in behind a boundary (cacheComponents). */}
      <Suspense fallback={<Skeleton className="h-44 w-full" />}>
        <LoginFormWithParams searchParams={searchParams} />
      </Suspense>

      <section aria-labelledby="demo" className="flex flex-col gap-2 rounded-lg border bg-surface p-4">
        <h2 id="demo" className="type-h3">
          ยังไม่อยากสมัคร?
        </h2>
        <p className="text-sm text-muted-foreground">
          ทดลองกับพอร์ตตัวอย่างที่ซื้อขายด้วยราคาจริงย้อนหลัง 3 ปี ใช้ได้ทุกเครื่องมือ ข้อมูลเป็นของคุณคนเดียวและถูกลบเองใน 7 วัน
          (บันทึกเป็นบัญชีถาวรด้วยอีเมลได้ภายหลัง)
        </p>
        <DemoButton variant="secondary" size="lg" className="w-full">
          ทดลองใช้ทันที ไม่ต้องสมัคร
        </DemoButton>
      </section>

      <p className="border-t pt-4 type-caption text-muted-foreground">
        การเข้าสู่ระบบถือว่ายอมรับการเก็บอีเมลเพื่อยืนยันตัวตนเท่านั้น ลบบัญชีและข้อมูลทั้งหมดได้ทุกเมื่อที่หน้าตั้งค่า
      </p>
    </div>
  );
}

async function LoginFormWithParams({ searchParams }: Pick<PageProps<"/login">, "searchParams">) {
  const params = await searchParams;
  const next = typeof params.next === "string" ? params.next : undefined;
  const error = typeof params.error === "string" ? ERRORS[params.error] : undefined;
  const notice = typeof params.notice === "string" ? NOTICES[params.notice] : undefined;
  return <LoginForm next={next} initialError={error} initialNotice={notice} />;
}
