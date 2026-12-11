import { CircleCheck, Info, OctagonAlert, TriangleAlert, type LucideIcon } from "lucide-react";
import type { Metadata } from "next";

import { Disclaimer } from "@/components/common/Disclaimer";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  formatCompact,
  formatNumber,
  formatPercent,
  formatRatio,
  formatSignedChange,
  formatTHB,
} from "@/lib/format";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Design System" };

/**
 * Internal style guide (PLAN.md §8): every token, type role and density rule rendered so
 * light/dark mode can be checked by eye. All numbers and names are fictional samples.
 */

type Swatch = readonly [className: string, token: string, note?: string];

const NEUTRALS: Swatch[] = [
  ["bg-background", "--bg", "page canvas"],
  ["bg-surface", "--surface", "panel, sidebar, table header"],
  ["bg-surface-hover", "--surface-hover", "hover"],
  ["bg-surface-raised shadow-raised", "--surface-raised", "popover, dialog"],
  ["bg-surface-selected", "--surface-selected", "selected / active"],
  ["bg-border", "--border", "panel border"],
  ["bg-border-strong", "--border-strong", "form control border"],
  ["bg-divider", "--divider", "table row line"],
  ["bg-foreground", "--text"],
  ["bg-muted-foreground", "--text-muted"],
  ["bg-disabled", "--text-disabled"],
];

const INTERACTION: Swatch[] = [
  ["bg-primary", "--primary", "primary-600, the one fill"],
  ["bg-primary-hover", "--primary-hover"],
  ["bg-primary-active", "--primary-active"],
  ["bg-brand", "--primary-text", "link / brand text"],
  ["bg-primary-subtle", "--primary-subtle"],
  ["bg-ring", "--focus-ring"],
];

const ASSET_CLASSES = [
  ["bg-ac-th-equity", "หุ้นไทย", "--ac-th-equity", 0.4],
  ["bg-ac-us-equity", "หุ้นสหรัฐ", "--ac-us-equity", 0.25],
  ["bg-ac-gold", "ทองคำ", "--ac-gold", 0.15],
  ["bg-ac-crypto", "คริปโต", "--ac-crypto", 0.1],
  ["bg-ac-cash", "เงินสด", "--ac-cash", 0.1],
] as const;

const TYPE_ROLES = [
  ["type-h1", "23 / 32", "600", "หัวข้อหน้า Page title"],
  ["type-h2", "19 / 28", "600", "หัวข้อส่วน Section title"],
  ["type-h3", "15 / 24", "600", "หัวข้อย่อย Item title"],
  ["type-body", "15 / 24", "400", "เนื้อหาหลัก Body ข้อความทั่วไป"],
  ["text-sm", "14 / 22", "400", "ตาราง เมนู ปุ่ม Controls and cells"],
  ["type-label", "13 / 20", "500", "ป้ายฟอร์ม หัวตาราง Label"],
  ["type-caption", "13 / 20", "400", "คำอธิบายประกอบ Caption"],
  ["type-micro", "12 / 16", "400", "1,234.56 ตัวเลขและอังกฤษเท่านั้น (แกนกราฟ)"],
] as const;

const BRAND_SCALE = [
  ["bg-primary-25", "25"],
  ["bg-primary-50", "50"],
  ["bg-primary-100", "100"],
  ["bg-primary-200", "200"],
  ["bg-primary-300", "300"],
  ["bg-primary-400", "400"],
  ["bg-primary-500", "500"],
  ["bg-primary-600", "600"],
  ["bg-primary-700", "700"],
  ["bg-primary-800", "800"],
  ["bg-primary-900", "900"],
] as const;

const ALERTS: Array<[string, LucideIcon, string, string]> = [
  ["border-success-border bg-success-subtle text-success", CircleCheck, "สำเร็จ", "บันทึกรายการเรียบร้อย"],
  ["border-warning-border bg-warning-subtle text-warning", TriangleAlert, "คำเตือน", "สัดส่วนทองคำเกิน band ±5.00%"],
  ["border-danger-border bg-danger-subtle text-danger", OctagonAlert, "ผิดพลาด", "ไม่สามารถดึงราคาได้ ลองใหม่อีกครั้ง"],
  ["border-info-border bg-info-subtle text-info", Info, "ข้อมูล", "ราคา ณ วันที่ 10/12/2026 (ข้อมูลสมมติ)"],
];

const SAMPLE_ROWS = [
  ["AAA", "หุ้นไทย", "bg-ac-th-equity", 12_500, 45.25, 0.0412],
  ["BBB", "หุ้นสหรัฐ", "bg-ac-us-equity", 40, 312.8, -0.0187],
  ["GOLD-A", "ทองคำ", "bg-ac-gold", 2, 41_250, 0.0065],
  ["CCC", "คริปโต", "bg-ac-crypto", 0.15, 2_150_000, -0.0731],
  ["CASH-THB", "เงินสด", "bg-ac-cash", 85_000, 1, 0],
] as const;

function Section({
  title,
  note,
  children,
  className,
}: {
  title: string;
  note?: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section className={cn("flex flex-col gap-3 border-t pt-4", className)}>
      <div>
        <h2 className="type-h3">{title}</h2>
        {note && <p className="type-caption text-muted-foreground">{note}</p>}
      </div>
      {children}
    </section>
  );
}

function SwatchList({ items }: { items: Swatch[] }) {
  return (
    <div className="flex flex-col gap-2">
      {items.map(([cls, token, note]) => (
        <div key={token} className="flex items-center gap-2.5">
          <div className={cn("size-7 shrink-0 rounded-sm border", cls)} />
          <div className="min-w-0">
            <p className="font-mono type-caption">{token}</p>
            {note && <p className="type-caption text-muted-foreground">{note}</p>}
          </div>
        </div>
      ))}
    </div>
  );
}

function Change({ value, kind }: { value: number; kind: "thb" | "percent" }) {
  const c = formatSignedChange(value, kind);
  return (
    <span
      className={cn(
        "num",
        c.direction === "up" && "text-gain",
        c.direction === "down" && "text-loss",
      )}
    >
      {c.arrow} {c.text}
    </span>
  );
}

/** Tiny static chart to preview chart chrome tokens (grid, axis, series, benchmark). */
function ChartPreview() {
  const series = [
    ["stroke-ac-th-equity", "0,70 40,62 80,66 120,48 160,52 200,38 240,30"],
    ["stroke-ac-gold", "0,80 40,78 80,72 120,70 160,64 200,60 240,56"],
  ] as const;
  return (
    <svg viewBox="0 0 260 110" className="h-36 w-full" role="img" aria-label="ตัวอย่างกราฟเส้น">
      {[10, 35, 60, 85].map((y) => (
        <line key={y} x1="0" x2="250" y1={y} y2={y} className="stroke-chart-grid" strokeWidth="1" />
      ))}
      <line x1="0" x2="250" y1="95" y2="95" className="stroke-chart-axis" strokeWidth="1" />
      <polyline
        points="0,75 40,72 80,70 120,64 160,62 200,55 240,50"
        className="stroke-chart-benchmark"
        strokeWidth="1.5"
        strokeDasharray="4 3"
        fill="none"
      />
      {series.map(([cls, pts]) => (
        <polyline key={cls} points={pts} className={cls} strokeWidth="2" fill="none" />
      ))}
      <line x1="160" x2="160" y1="5" y2="95" className="stroke-chart-crosshair" strokeWidth="1" />
      {["ม.ค.", "เม.ย.", "ก.ค.", "ต.ค."].map((m, i) => (
        <text key={m} x={i * 75 + 2} y="108" className="fill-muted-foreground type-micro">
          {m}
        </text>
      ))}
    </svg>
  );
}

export default function DesignPage() {
  return (
    <div className="mx-auto flex max-w-7xl flex-col gap-10">
      <div className="flex flex-col gap-1">
        <h1 className="type-h1">Design System</h1>
        <p className="text-muted-foreground">
          Tokens, typography, density และ data viz (PLAN.md §8) ชื่อและตัวเลขทั้งหมดในหน้านี้เป็นข้อมูลสมมติ
        </p>
      </div>

      {/* ── Brand ── */}
      <Section title="Brand scale" note="primary-25 ถึง 900 ใช้ผ่านคลาส เช่น bg-primary-50, border-primary-300">
        <div className="grid grid-cols-11 gap-1">
          {BRAND_SCALE.map(([cls, step]) => (
            <div key={step} className="flex flex-col gap-1">
              <div className={cn("h-10 rounded-sm border", cls)} />
              <span className="num type-micro text-muted-foreground">{step}</span>
            </div>
          ))}
        </div>
      </Section>

      {/* ── Typography ── */}
      <Section
        title="Typography (Roboto + Noto Sans Thai)"
        note="Body 15px, line-height ≥ 1.45 สำหรับข้อความที่มีภาษาไทย (สระและวรรณยุกต์บนล่าง)"
      >
        <div className="grid gap-x-6 gap-y-1.5 md:grid-cols-[8rem_5rem_3rem_1fr]">
          {TYPE_ROLES.map(([cls, size, weight, sample]) => (
            <div key={cls} className="contents">
              <code className="type-caption text-brand">{cls}</code>
              <span className="num type-caption text-muted-foreground">{size}</span>
              <span className="num type-caption text-muted-foreground">{weight}</span>
              <p className={cls}>{sample}</p>
            </div>
          ))}
          <code className="type-caption text-brand">type-kpi</code>
          <span className="num type-caption text-muted-foreground">30 / 38</span>
          <span className="num type-caption text-muted-foreground">600</span>
          <p className="type-kpi">{formatTHB(1234567.89)}</p>
        </div>
        <p className="type-body text-muted-foreground">
          ผสมภาษา: พอร์ต Growth มี Sharpe Ratio {formatRatio(0.8512)} และ Max Drawdown{" "}
          <span className="num">{formatPercent(-0.1834)}</span> (ทดสอบสระล่าง: ฤดูกาล ฎีกา ปฏิทิน ญาติ)
        </p>
      </Section>

      {/* ── Colors ── */}
      <div className="grid gap-x-6 gap-y-10 md:grid-cols-2 xl:grid-cols-4">
        <Section title="Neutrals" note="เทาอมฟ้า (OKLCH h 255) ตามโทนแบรนด์">
          <SwatchList items={NEUTRALS} />
        </Section>
        <Section title="Interaction" note="fill primary-600, ลิงก์ primary-600 และ 300 ในโหมดมืด">
          <SwatchList items={INTERACTION} />
        </Section>
        <Section title="Alert" note="fg, subtle และ border ทุกคู่ ≥ 4.5:1">
          <div className="flex flex-col gap-2">
            {ALERTS.map(([cls, Icon, title, body]) => (
              <div key={title} role="status" className={cn("flex gap-2 rounded-md border px-2.5 py-2", cls)}>
                <Icon className="mt-0.5 size-4 shrink-0" aria-hidden />
                <p>
                  <span className="font-medium">{title}</span>{" "}
                  <span className="text-foreground">{body}</span>
                </p>
              </div>
            ))}
            <div className="flex flex-wrap gap-1.5 pt-1">
              <Badge variant="success">สำเร็จ</Badge>
              <Badge variant="warning">เกิน band</Badge>
              <Badge variant="destructive">ผิดพลาด</Badge>
              <Badge variant="info">ข้อมูล</Badge>
              <Badge variant="brand">ใหม่</Badge>
              <Badge variant="secondary">ร่าง</Badge>
            </div>
          </div>
        </Section>
        <Section title="Market direction" note="สีคู่กับ ▲▼ และ +/− เสมอ">
          <div className="grid grid-cols-2 gap-y-1.5">
            <span className="text-muted-foreground">กำไร (บาท)</span>
            <Change value={15234.5} kind="thb" />
            <span className="text-muted-foreground">ขาดทุน (%)</span>
            <Change value={-0.0325} kind="percent" />
            <span className="text-muted-foreground">ไม่เปลี่ยน</span>
            <Change value={0} kind="percent" />
          </div>
          <div className="grid grid-cols-2 gap-1.5 pt-1">
            <div className="num rounded-sm bg-gain-subtle px-2 py-1 text-gain">▲ +4.12%</div>
            <div className="num rounded-sm bg-loss-subtle px-2 py-1 text-loss">▼ −7.31%</div>
          </div>
        </Section>
      </div>

      {/* ── Visualization ── */}
      <div className="grid gap-x-6 gap-y-10 lg:grid-cols-3">
        <Section
          title="Asset class"
          note="ลำดับคงที่ทุกกราฟ ผ่าน contrast ≥ 3:1 และแยกได้เมื่อจำลองตาบอดสี (protan, deutan)"
        >
          <div className="flex h-6 overflow-hidden rounded-sm" role="img" aria-label="แถบสัดส่วนตัวอย่าง">
            {ASSET_CLASSES.map(([cls, label, , w]) => (
              <div key={label} className={cls} style={{ width: `${w * 100}%` }} />
            ))}
          </div>
          <div className="grid grid-cols-2 gap-x-4 gap-y-1">
            {ASSET_CLASSES.map(([cls, label, token, w]) => (
              <div key={token} className="flex items-center gap-2">
                <span className={cn("size-2.5 shrink-0 rounded-[2px]", cls)} />
                <span className="flex-1">{label}</span>
                <span className="num text-muted-foreground">{formatPercent(w)}</span>
              </div>
            ))}
          </div>
        </Section>
        <Section title="Chart chrome" note="grid, axis, crosshair และ benchmark (เส้นประ)">
          <ChartPreview />
        </Section>
        <Section title="Scales" note="sequential (ขนาด) และ diverging (correlation −1 … +1)">
          <div className="flex flex-col gap-2">
            <div className="flex h-6 overflow-hidden rounded-sm">
              {["bg-seq-1", "bg-seq-2", "bg-seq-3", "bg-seq-4", "bg-seq-5"].map((c) => (
                <div key={c} className={cn("flex-1", c)} />
              ))}
            </div>
            <div className="flex h-6 overflow-hidden rounded-sm">
              {["bg-div-neg-2", "bg-div-neg-1", "bg-div-mid", "bg-div-pos-1", "bg-div-pos-2"].map((c) => (
                <div key={c} className={cn("flex-1", c)} />
              ))}
            </div>
            <div className="num flex justify-between type-micro text-muted-foreground">
              <span>−1.00</span>
              <span>0.00</span>
              <span>+1.00</span>
            </div>
          </div>
        </Section>
      </div>

      {/* ── Density ── */}
      <Section
        title="Density (compact table)"
        note="แถว 32px, ตัวอักษร 14px, ตัวเลขชิดขวา tabular-nums, เส้นคั่น divider, แถวที่เลือก surface-selected"
      >
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="h-row border-b text-left type-label text-muted-foreground">
                <th className="px-2.5 font-medium">สินทรัพย์</th>
                <th className="px-2.5 font-medium">ประเภท</th>
                <th className="px-2.5 text-right font-medium">จำนวน</th>
                <th className="px-2.5 text-right font-medium">ราคา (บาท)</th>
                <th className="px-2.5 text-right font-medium">มูลค่า (บาท)</th>
                <th className="px-2.5 text-right font-medium">เปลี่ยนแปลง</th>
              </tr>
            </thead>
            <tbody>
              {SAMPLE_ROWS.map(([sym, cls, dot, qty, price, chg], i) => (
                <tr
                  key={sym}
                  className={cn(
                    "h-row border-b border-divider last:border-0 hover:bg-surface-hover",
                    i === 1 && "bg-surface-selected hover:bg-surface-selected",
                  )}
                >
                  <td className="px-2.5 font-medium">{sym}</td>
                  <td className="px-2.5">
                    <span className="flex items-center gap-1.5">
                      <span className={cn("size-2 rounded-[2px]", dot)} />
                      {cls}
                    </span>
                  </td>
                  <td className="num px-2.5 text-right">{formatNumber(qty)}</td>
                  <td className="num px-2.5 text-right">{formatNumber(price)}</td>
                  <td className="num px-2.5 text-right">{formatNumber(qty * price)}</td>
                  <td className="px-2.5 text-right">
                    <Change value={chg} kind="percent" />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="type-caption text-muted-foreground">
          มูลค่ารวม <span className="num">{formatCompact(1_116_406)}</span> บาท (แกนกราฟใช้แบบย่อ, tooltip ใช้ค่าเต็ม)
        </p>
      </Section>

      {/* ── Components ── */}
      <div className="grid gap-x-6 gap-y-10 lg:grid-cols-2">
        <Section title="Buttons" note="default 32px, sm 28px, lg 40px, focus ring ทึบ (กด Tab เพื่อดู)">
          <div className="flex flex-wrap items-center gap-2">
            <Button>Primary</Button>
            <Button variant="outline">Outline</Button>
            <Button variant="secondary">Secondary</Button>
            <Button variant="ghost">Ghost</Button>
            <Button variant="destructive">ยืนยันการลบ</Button>
            <Button variant="link">ลิงก์</Button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm">Small</Button>
            <Button>Default</Button>
            <Button size="lg">Large</Button>
            <Button disabled>Disabled</Button>
          </div>
        </Section>
        <Section title="Radius และ Elevation" note="radius 4, 6, 8, 12 และ shadow ใช้เฉพาะ layer ที่ลอย">
          <div className="flex flex-wrap items-end gap-3">
            {["rounded-sm", "rounded-md", "rounded-lg", "rounded-xl"].map((r) => (
              <div key={r} className={cn("grid size-14 place-items-center border bg-surface type-micro", r)}>
                {r.replace("rounded-", "")}
              </div>
            ))}
            <div className="grid h-14 w-28 place-items-center rounded-lg border bg-surface-raised shadow-raised type-caption">
              raised
            </div>
            <div className="grid h-14 w-28 place-items-center rounded-lg border bg-surface-raised shadow-overlay type-caption">
              overlay
            </div>
          </div>
        </Section>
      </div>

      <Disclaimer variant="banner" />
      <Disclaimer />
    </div>
  );
}
