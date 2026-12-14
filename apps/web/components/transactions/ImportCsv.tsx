"use client";

import { CircleAlert, CircleCheck, Download, FileUp, Info, LoaderCircle, SkipForward } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useRef, useState, useTransition } from "react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatNumber, formatQuantity } from "@/lib/format";
import { CSV_COLUMNS, MAX_IMPORT_BYTES, MAX_IMPORT_ROWS } from "@/lib/transactions/csv";
import { importTransactions } from "@/lib/transactions/import";
import type { ImportResult, ImportRow } from "@/lib/transactions/import-types";
import { cn } from "@/lib/utils";

const TH = "h-row px-2 font-medium first:pl-5 last:pr-5";
const TD = "h-row px-2 first:pl-5 last:pr-5";

const STATUS: Record<ImportRow["status"], { label: string; variant: "success" | "destructive" | "secondary" }> = {
  ok: { label: "พร้อมนำเข้า", variant: "success" },
  error: { label: "ต้องแก้", variant: "destructive" },
  duplicate: { label: "ข้าม (ซ้ำ)", variant: "secondary" },
};

/** A decimal as written in the file, shown with separators when it parses; otherwise as is. */
const shown = (raw: string, places = 2) => {
  const v = raw.replace(/,/g, "").trim();
  return /^\d+(\.\d+)?$/.test(v) ? formatQuantity(v, Math.max(places, v.split(".")[1]?.length ?? 0)) : raw;
};

/**
 * CSV import in two steps: choose a file → the server checks every row against the ledger and
 * shows what it will do → import. Nothing is written until the second click, and then only when
 * every row passed.
 */
export function ImportCsv({ portfolioId }: { portfolioId: string }) {
  const router = useRouter();
  const inputId = useId();
  const fileRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<{ name: string; text: string } | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [pending, startTransition] = useTransition();

  const check = (text: string, commit: boolean) =>
    startTransition(async () => {
      const res = await importTransactions(portfolioId, text, commit);
      setResult(res);
      if (res.status === "imported") {
        toast.success(res.message);
        if (res.warning) toast.warning(res.warning);
        router.push(`/p/${portfolioId}/transactions`);
      }
    });

  const onFile = async (f: File | undefined) => {
    setResult(null);
    if (!f) return setFile(null);
    if (f.size > MAX_IMPORT_BYTES) {
      setFile(null);
      setResult({
        status: "error",
        message: `ไฟล์ใหญ่เกิน ${MAX_IMPORT_BYTES / 1024} KB`,
        rows: [],
        counts: { ok: 0, error: 0, duplicate: 0 },
      });
      return;
    }
    const text = await f.text();
    setFile({ name: f.name, text });
    check(text, false);
  };

  const ready = result?.status === "preview" && !result.message && result.counts.ok > 0;

  return (
    <div className="flex flex-col gap-5">
      <section className="flex flex-col gap-4 rounded-xl border bg-surface-card p-5 shadow-card">
        <div className="flex flex-col gap-1">
          <h2 className="type-h3">1. เตรียมไฟล์</h2>
          <p className="text-sm text-muted-foreground">
            ไฟล์ CSV (UTF-8) หนึ่งแถวต่อหนึ่งรายการ ไม่เกิน {formatNumber(MAX_IMPORT_ROWS, 0)} แถว
            ใช้รูปแบบเดียวกับไฟล์ที่ส่งออกจากหน้ารายการซื้อขาย
          </p>
        </div>
        <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
          <div>
            <dt className="font-medium">ซื้อ / ขาย (buy, sell)</dt>
            <dd className="text-muted-foreground">
              symbol, quantity, price และ fee (ถ้ามี) — หุ้นไทยใช้ PTT หรือ PTT.BK, ทองคำใช้ GOLD (หน่วยบาททองคำ หรือใส่ unit = oz)
            </dd>
          </div>
          <div>
            <dt className="font-medium">ฝาก / ถอนเงิน (deposit, withdraw)</dt>
            <dd className="text-muted-foreground">currency (THB หรือ USD) และ amount</dd>
          </div>
          <div>
            <dt className="font-medium">วันที่</dt>
            <dd className="text-muted-foreground">YYYY-MM-DD หรือ DD/MM/YYYY ทั้ง ค.ศ. และ พ.ศ.</dd>
          </div>
          <div>
            <dt className="font-medium">รายการดอลลาร์</dt>
            <dd className="text-muted-foreground">fx_rate = บาทต่อ 1 ดอลลาร์ เว้นว่างได้ ระบบใช้อัตราของวันนั้น</dd>
          </div>
        </dl>
        <p className="flex items-start gap-2 rounded-md border border-info-border bg-info-subtle px-3 py-2 text-sm text-info">
          <Info className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>
            ไม่ต้องใส่เงินปันผล ระบบบันทึกให้อัตโนมัติจากวันขึ้นเครื่องหมาย XD และรายการที่ตรงกับที่มีอยู่แล้วจะถูกข้าม
            นำเข้าไฟล์เดิมซ้ำจึงไม่ทำให้รายการเพิ่มเป็นสองเท่า
          </span>
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" asChild>
            <a href={`/p/${portfolioId}/transactions/export?template=1`} download>
              <Download aria-hidden /> ดาวน์โหลดไฟล์ตัวอย่าง
            </a>
          </Button>
          <span className="type-caption text-muted-foreground">
            คอลัมน์: <span className="font-mono">{CSV_COLUMNS.join(", ")}</span>
          </span>
        </div>
      </section>

      <section className="flex flex-col gap-4 rounded-xl border bg-surface-card p-5 shadow-card">
        <h2 className="type-h3">2. เลือกไฟล์และตรวจสอบ</h2>
        <div className="flex flex-wrap items-center gap-3">
          <input
            ref={fileRef}
            id={inputId}
            type="file"
            accept=".csv,text/csv"
            className="sr-only"
            onChange={(e) => void onFile(e.target.files?.[0])}
          />
          <Button variant={file ? "outline" : "default"} onClick={() => fileRef.current?.click()} disabled={pending}>
            <FileUp aria-hidden /> {file ? "เลือกไฟล์อื่น" : "เลือกไฟล์ CSV"}
          </Button>
          {file && <span className="truncate text-sm text-muted-foreground">{file.name}</span>}
          {pending && (
            <span className="flex items-center gap-1.5 text-sm text-muted-foreground" role="status">
              <LoaderCircle className="size-4 animate-spin" aria-hidden /> กำลังตรวจสอบ…
            </span>
          )}
        </div>

        {result && (result.status === "error" || result.message) && (
          <p
            role="alert"
            className="flex items-start gap-2 rounded-md border border-danger-border bg-danger-subtle px-3 py-2 text-sm text-danger"
          >
            <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
            <span>{result.message}</span>
          </p>
        )}

        {result && result.rows.length > 0 && (
          <>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm" aria-live="polite">
              <span className="flex items-center gap-1.5">
                <CircleCheck className="size-4 text-success" aria-hidden />
                พร้อมนำเข้า <span className="num font-medium">{formatNumber(result.counts.ok, 0)}</span>
              </span>
              <span className="flex items-center gap-1.5">
                <CircleAlert className="size-4 text-danger" aria-hidden />
                ต้องแก้ <span className="num font-medium">{formatNumber(result.counts.error, 0)}</span>
              </span>
              <span className="flex items-center gap-1.5">
                <SkipForward className="size-4 text-muted-foreground" aria-hidden />
                ข้าม (ซ้ำ) <span className="num font-medium">{formatNumber(result.counts.duplicate, 0)}</span>
              </span>
            </div>
            <PreviewTable rows={result.rows} />
          </>
        )}
      </section>

      <div className="flex flex-wrap items-center justify-end gap-2">
        <Button variant="ghost" asChild>
          <Link href={`/p/${portfolioId}/transactions`}>ยกเลิก</Link>
        </Button>
        <Button disabled={!ready || pending || !file} onClick={() => file && check(file.text, true)}>
          {pending && ready ? <LoaderCircle className="animate-spin" aria-hidden /> : <FileUp aria-hidden />}
          นำเข้า {ready ? `${formatNumber(result.counts.ok, 0)} รายการ` : ""}
        </Button>
      </div>
    </div>
  );
}

function PreviewTable({ rows }: { rows: ImportRow[] }) {
  // Problems first, so a long file does not hide them below the fold.
  const ordered = [...rows].sort((a, b) => Number(b.status === "error") - Number(a.status === "error") || a.line - b.line);
  return (
    <div className="relative max-h-[28rem] overflow-auto rounded-lg border [&_tbody>tr:last-child]:border-b-0">
      <table className="w-full min-w-[720px] border-collapse text-sm">
        <caption className="sr-only">ผลตรวจแต่ละแถวของไฟล์ แถวที่ต้องแก้อยู่บนสุด</caption>
        <thead className="sticky top-0 z-10">
          <tr className="border-b bg-surface text-left type-label text-muted-foreground">
            <th scope="col" className={cn(TH, "w-14")}>
              แถว
            </th>
            <th scope="col" className={TH}>
              สถานะ
            </th>
            <th scope="col" className={TH}>
              วันที่
            </th>
            <th scope="col" className={TH}>
              ประเภท
            </th>
            <th scope="col" className={TH}>
              สินทรัพย์
            </th>
            <th scope="col" className={cn(TH, "text-right")}>
              จำนวน / เงิน
            </th>
            <th scope="col" className={cn(TH, "text-right")}>
              ราคา
            </th>
          </tr>
        </thead>
        <tbody>
          {ordered.map((r) => (
            <tr key={r.line} className="border-b border-divider align-top">
              <td className={cn(TD, "num text-muted-foreground")}>{r.line}</td>
              <td className={cn(TD, "py-2")}>
                <Badge variant={STATUS[r.status].variant}>{STATUS[r.status].label}</Badge>
                {r.message && (
                  <p className={cn("mt-1 max-w-80 type-caption", r.status === "error" ? "text-danger" : "text-muted-foreground")}>
                    {r.message}
                  </p>
                )}
              </td>
              <td className={cn(TD, "num whitespace-nowrap")}>{r.date}</td>
              <td className={TD}>{r.type}</td>
              <td className={cn(TD, "font-medium")}>{r.label}</td>
              <td className={cn(TD, "num text-right whitespace-nowrap")}>{shown(r.quantity || r.amount, 0)}</td>
              <td className={cn(TD, "num text-right whitespace-nowrap")}>{r.price ? shown(r.price) : ""}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
