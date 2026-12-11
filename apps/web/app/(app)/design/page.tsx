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
 * Internal style guide: renders tokens, type scale and number formats so light/dark mode
 * can be checked by eye. Sample numbers below are illustrative only — not market data.
 */

const NEUTRALS = [
  ["bg-background", "--bg"],
  ["bg-surface", "--surface"],
  ["bg-surface-hover", "--surface-hover"],
  ["bg-border", "--border"],
  ["bg-foreground", "--text"],
  ["bg-muted-foreground", "--text-muted"],
] as const;

const SEMANTIC = [
  ["bg-primary", "--primary"],
  ["bg-gain", "--gain"],
  ["bg-loss", "--loss"],
  ["bg-warning", "--warning"],
  ["bg-info", "--info"],
] as const;

const ASSET_CLASSES = [
  ["bg-ac-th-equity", "หุ้นไทย", "--ac-th-equity"],
  ["bg-ac-us-equity", "หุ้นสหรัฐ", "--ac-us-equity"],
  ["bg-ac-gold", "ทองคำ", "--ac-gold"],
  ["bg-ac-crypto", "คริปโต", "--ac-crypto"],
  ["bg-ac-cash", "เงินสด", "--ac-cash"],
] as const;

function Swatch({ className, label, sub }: { className: string; label: string; sub?: string }) {
  return (
    <div className="flex items-center gap-3">
      <div className={cn("size-10 shrink-0 rounded-md border", className)} />
      <div>
        <p className="text-sm font-medium">{label}</p>
        {sub && <p className="font-mono text-xs text-muted-foreground">{sub}</p>}
      </div>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-4 rounded-lg border p-6">
      <h2 className="text-base font-semibold">{title}</h2>
      {children}
    </section>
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

export default function DesignPage() {
  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold">Design System</h1>
        <p className="text-sm text-muted-foreground">
          Tokens, typography และรูปแบบตัวเลข (PLAN.md §8) — ตัวเลขในหน้านี้เป็นตัวอย่างเท่านั้น
        </p>
      </div>

      <div className="grid gap-6 md:grid-cols-3">
        <Section title="Neutral">
          {NEUTRALS.map(([cls, token]) => (
            <Swatch key={token} className={cls} label={token} />
          ))}
        </Section>
        <Section title="Semantic">
          {SEMANTIC.map(([cls, token]) => (
            <Swatch key={token} className={cls} label={token} />
          ))}
        </Section>
        <Section title="Asset class (ลำดับคงที่ทุกกราฟ)">
          {ASSET_CLASSES.map(([cls, label, token]) => (
            <Swatch key={token} className={cls} label={label} sub={token} />
          ))}
        </Section>
      </div>

      <Section title="Typography — 12 / 14 / 16 / 20 / 24 / 32">
        <div className="flex flex-col gap-2">
          <p className="text-xs">12 — คำอธิบายประกอบ Caption</p>
          <p className="text-sm">14 — เนื้อหาหลัก Body text สำหรับรายละเอียดพอร์ต</p>
          <p className="text-base">16 — หัวข้อย่อย Subheading</p>
          <p className="text-xl font-semibold">20 — หัวข้อการ์ด Card title</p>
          <p className="text-2xl font-semibold">24 — หัวข้อหน้า Page title</p>
          <p className="num text-kpi font-semibold">1,234,567.89</p>
        </div>
      </Section>

      <Section title="Number formatting (lib/format)">
        <div className="grid gap-x-8 gap-y-2 text-sm sm:grid-cols-2">
          <span className="text-muted-foreground">formatTHB(1234567.891)</span>
          <span className="num">{formatTHB(1234567.891)}</span>
          <span className="text-muted-foreground">formatNumber(98765.4)</span>
          <span className="num">{formatNumber(98765.4)}</span>
          <span className="text-muted-foreground">formatPercent(0.055)</span>
          <span className="num">{formatPercent(0.055)}</span>
          <span className="text-muted-foreground">formatRatio(0.8512)</span>
          <span className="num">{formatRatio(0.8512)}</span>
          <span className="text-muted-foreground">formatCompact(1234567)</span>
          <span className="num">{formatCompact(1234567)}</span>
          <span className="text-muted-foreground">P/L บวก</span>
          <Change value={15234.5} kind="thb" />
          <span className="text-muted-foreground">P/L ลบ</span>
          <Change value={-0.0325} kind="percent" />
        </div>
      </Section>

      <Section title="Components">
        <div className="flex flex-wrap items-center gap-3">
          <Button>Primary</Button>
          <Button variant="outline">Outline</Button>
          <Button variant="secondary">Secondary</Button>
          <Button variant="ghost">Ghost</Button>
          <Badge>Badge</Badge>
          <Badge variant="outline" className="border-warning text-warning">
            เกิน band ±5.00%
          </Badge>
        </div>
        <Disclaimer variant="banner" />
      </Section>

      <Disclaimer />
    </div>
  );
}
