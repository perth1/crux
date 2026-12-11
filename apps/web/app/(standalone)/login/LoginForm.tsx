"use client";

import { CircleCheck, MailCheck, OctagonAlert } from "lucide-react";
import { useActionState, useState } from "react";
import { useFormStatus } from "react-dom";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { sendMagicLink, signInWithGoogle, type LoginState } from "@/lib/auth/actions";

function SubmitButton({ children, pendingText, ...props }: React.ComponentProps<typeof Button> & { pendingText: string }) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" disabled={pending} {...props}>
      {pending ? pendingText : children}
    </Button>
  );
}

export function LoginForm({
  next,
  initialError,
  initialNotice,
}: {
  next?: string;
  initialError?: string;
  initialNotice?: string;
}) {
  const [state, formAction] = useActionState<LoginState, FormData>(sendMagicLink, { status: "idle" });
  const [dismissedSent, setDismissedSent] = useState(false);
  const error = state.status === "error" ? state.message : state.status === "idle" ? initialError : undefined;

  if (state.status === "sent" && !dismissedSent) {
    return (
      <div role="status" className="flex flex-col gap-3 rounded-md border border-success-border bg-success-subtle p-3">
        <div className="flex gap-2 text-success">
          <MailCheck className="mt-0.5 size-4 shrink-0" aria-hidden />
          <p className="font-medium">ส่งลิงก์เข้าสู่ระบบแล้ว</p>
        </div>
        <p>
          ตรวจสอบอีเมล <span className="font-medium">{state.email}</span> แล้วกดลิงก์
          <span className="text-muted-foreground"> — เปิดในเบราว์เซอร์นี้ ลิงก์ใช้ได้ภายใน 1 ชั่วโมง</span>
        </p>
        <Button variant="link" className="self-start" onClick={() => setDismissedSent(true)}>
          ใช้อีเมลอื่น
        </Button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {initialNotice && state.status === "idle" && (
        <div role="status" className="flex gap-2 rounded-md border border-success-border bg-success-subtle px-2.5 py-2 text-success">
          <CircleCheck className="mt-0.5 size-4 shrink-0" aria-hidden />
          <p>{initialNotice}</p>
        </div>
      )}
      {error && (
        <div role="alert" className="flex gap-2 rounded-md border border-danger-border bg-danger-subtle px-2.5 py-2 text-danger">
          <OctagonAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          <p>{error}</p>
        </div>
      )}

      <form action={signInWithGoogle}>
        {next && <input type="hidden" name="next" value={next} />}
        <SubmitButton variant="outline" size="lg" className="w-full" pendingText="กำลังไปที่ Google…">
          {/* eslint-disable-next-line @next/next/no-img-element -- brand mark, static SVG */}
          <img src="/google.svg" alt="" className="size-4" />
          ดำเนินการต่อด้วย Google
        </SubmitButton>
      </form>

      <div className="flex items-center gap-3 type-caption text-muted-foreground">
        <span className="h-px flex-1 bg-border" />
        หรือรับลิงก์ทางอีเมล
        <span className="h-px flex-1 bg-border" />
      </div>

      <form action={formAction} className="flex flex-col gap-3" onSubmit={() => setDismissedSent(false)}>
        {next && <input type="hidden" name="next" value={next} />}
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="email">อีเมล</Label>
          <Input
            id="email"
            name="email"
            type="email"
            inputMode="email"
            autoComplete="email"
            placeholder="you@example.com"
            defaultValue={state.email}
            required
            aria-invalid={state.status === "error" || undefined}
          />
        </div>
        <SubmitButton size="lg" pendingText="กำลังส่งลิงก์…">
          ส่งลิงก์เข้าสู่ระบบ
        </SubmitButton>
      </form>
    </div>
  );
}
